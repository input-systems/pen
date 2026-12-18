import type {
	ApplyOptions,
	BlockHandle,
	DocumentState,
	DocumentOp,
	Editor,
	Point,
	StructuralOriginTag,
	TextSelection,
} from "@input/pen-types";
import {
	sliceInlineDeltas,
	spliceInsertsFromDeltas,
	spliceDeleteOp,
	spliceInsertOp,
} from "../ops/recipes";
import {
	documentOrderedTextPoints,
	getSelectionBlockRange,
} from "../selection/helpers";
import { usesInlineTextSelection } from "../schema/fieldEditorCapabilities";
import { marksAtOffset } from "./commandBlockContext";

/** One text edit and its resulting caret. Pass structural through to editor.apply. */
export type RangeReplaceResult = {
	ops: DocumentOp[];
	caret: Point;
	structural?: StructuralOriginTag;
};

/**
 * Plan a logical text replacement without mutating the editor.
 * Returns null for stale endpoints. Use an empty string for a range deletion.
 * By default strings take the typing marks at the ordered insertion point.
 * Pass explicit marks (including an empty object) to override that policy.
 */
export function replaceRangeOps(
	editor: Editor,
	selection: TextSelection,
	text: string,
	marks?: Record<string, unknown | null>,
): RangeReplaceResult | null {
	const range = resolveReplacementRange(editor, selection);
	if (!range) return null;
	const { start, end, first, last } = range;
	const target = first.editable ? first : last;
	if (!target.editable && text) return null;
	const offset = first.editable ? start.offset : 0;
	const insertionMarks = text
		? (marks ?? marksAtOffset(target.block, offset, editor.schema))
		: undefined;
	if (first === last) {
		return replaceInBlock(start, end, text, insertionMarks);
	}

	const deletions = coveredBlockDeletions(
		editor.documentState,
		selection,
		range,
	);
	if (!target.editable) {
		return deletions.length ? { ops: deletions, caret: start } : null;
	}

	const ops = trimEndpoints(range);
	if (text)
		ops.push(spliceInsertOp(target.block.id, offset, text, insertionMarks));
	const caret = { blockId: target.block.id, offset: offset + text.length };
	if (!first.editable || !last.editable)
		return { ops: [...ops, ...deletions], caret };

	const suffix = sliceInlineDeltas(last.block.inlineDeltas(), end.offset);
	ops.push(...spliceInsertsFromDeltas(first.block.id, caret.offset, suffix));
	ops.push(...deletions);
	return {
		ops,
		caret,
		structural: {
			kind: "merge",
			targetBlockId: first.block.id,
			sourceBlockId: last.block.id,
			joinOffset: caret.offset,
			sourceOffset: end.offset,
		},
	};
}

type ReplacementBlock = {
	block: BlockHandle;
	editable: boolean;
	length: number;
};

type ReplacementRange = {
	start: Point;
	end: Point;
	first: ReplacementBlock;
	last: ReplacementBlock;
};

function resolveReplacementRange(
	editor: Editor,
	selection: TextSelection,
): ReplacementRange | null {
	const range = documentOrderedTextPoints(editor, selection);
	if (!range) return null;
	const { start, end } = range;
	const first = replacementBlock(editor, start.blockId);
	const last =
		start.blockId === end.blockId
			? first
			: replacementBlock(editor, end.blockId);
	if (!first || !last) return null;
	if (first === last && !first.editable) return null;
	if (
		!isValidOffset(start.offset, first.length) ||
		!isValidOffset(end.offset, last.length)
	)
		return null;
	return { start, end, first, last };
}

function replacementBlock(
	editor: Editor,
	blockId: string,
): ReplacementBlock | null {
	const block = editor.getBlock(blockId);
	if (!block) return null;
	const editable = usesInlineTextSelection(editor.schema.resolve(block.type));
	return { block, editable, length: editable ? block.length() : 1 };
}

function replaceInBlock(
	start: Point,
	end: Point,
	text: string,
	marks?: Record<string, unknown | null>,
): RangeReplaceResult {
	const ops: DocumentOp[] = [];
	if (start.offset !== end.offset || text.length > 0) {
		ops.push({
			type: "splice-text",
			blockId: start.blockId,
			from: start.offset,
			to: end.offset,
			insert: text,
			...(marks && { marks }),
		});
	}
	return {
		ops,
		caret: { blockId: start.blockId, offset: start.offset + text.length },
	};
}

function trimEndpoints({
	first,
	last,
	start,
	end,
}: ReplacementRange): DocumentOp[] {
	const ops: DocumentOp[] = [];
	if (first.editable && start.offset < first.length)
		ops.push(
			spliceDeleteOp(
				first.block.id,
				start.offset,
				first.length - start.offset,
			),
		);
	if (last.editable && end.offset > 0)
		ops.push(spliceDeleteOp(last.block.id, 0, end.offset));
	return ops;
}

function coveredBlockDeletions(
	state: DocumentState,
	selection: TextSelection,
	{ first, last, start, end }: ReplacementRange,
): DocumentOp[] {
	const covered = getSelectionBlockRange(state, selection);
	const includeFirst = !first.editable && start.offset === 0;
	const includeLast =
		(first.editable && last.editable) ||
		(!last.editable && end.offset === 1);
	return rangeBlockDeletions(
		state,
		covered.slice(includeFirst ? 0 : 1, includeLast ? undefined : -1),
	);
}

function isValidOffset(offset: number, length: number): boolean {
	return Number.isInteger(offset) && offset >= 0 && offset <= length;
}

/** A children-array container owns its subtree. Delete it only if the
 * entire subtree is covered, then omit deletes already implied by its parent.
 * Children stored via parentId remain in blockOrder and need their own op. */
function rangeBlockDeletions(
	state: DocumentState,
	covered: readonly string[],
): DocumentOp[] {
	const removed = new Set(covered);
	for (let i = covered.length - 1; i >= 0; i--) {
		const id = covered[i]!;
		if (
			state
				.childrenOf(id)
				.some(
					(child) => state.indexOf(child) < 0 && !removed.has(child),
				)
		) {
			removed.delete(id);
		}
	}
	const ops: DocumentOp[] = [];
	for (const blockId of removed) {
		const parent = state.parentOf(blockId);
		if (parent && removed.has(parent) && state.indexOf(blockId) < 0)
			continue;
		ops.push({ type: "delete-block", blockId });
	}
	return ops;
}

/** Execute the same plan for commands and public selection methods. */
export function applyTextReplacement(
	editor: Editor,
	selection: TextSelection,
	text: string,
	options?: ApplyOptions,
	marks?: Record<string, unknown | null>,
): boolean {
	const replacement = replaceRangeOps(editor, selection, text, marks);
	if (!replacement) return false;
	const { ops, caret, structural } = replacement;
	if (!ops.length) return true;
	const before = editor.lastChangeSummary;
	editor.apply(ops, { ...options, structural });
	if (editor.lastChangeSummary !== before && editor.getBlock(caret.blockId)) {
		editor.selectText(caret.blockId, caret.offset, caret.offset);
	}
	return true;
}
