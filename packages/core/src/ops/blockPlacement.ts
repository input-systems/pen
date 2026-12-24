import type {
	DocumentOp,
	Editor,
	Position,
	Point,
	StructuralOriginTag,
} from "@input/pen-types";
import { generateId } from "@input/pen-types";
import {
	blocksToOps,
	inlineContentToOps,
	type PendingBlock,
} from "../importerUtils";
import { buildSplitBlockRecipe, spliceDeleteOp } from "./recipes";

interface BlockPlacement {
	/** applied first, on its own, so AN14 anchor repair sees the split */
	split: { ops: DocumentOp[]; structural: StructuralOriginTag } | null;
	ops: DocumentOp[];
	/** offset is absent when the caret lands on a block without inline content */
	caret: { blockId: string; offset?: number } | null;
}

/** IOP9: place blocks at a caret or replace an ordered inline range. The host activates the returned caret. */
export function placeBlocksAtCaret(
	editor: Editor,
	blocks: PendingBlock[],
	cursor: Point | null,
	options: { undoGroup: boolean; end?: Point },
): BlockPlacement["caret"] {
	if (!blocks.length) return null;
	const { end } = options;
	let tail: Point | undefined;
	let undoGroup = options.undoGroup;
	if (
		cursor &&
		end &&
		(cursor.blockId !== end.blockId || cursor.offset !== end.offset)
	) {
		const first = editor.getBlock(cursor.blockId);
		const last = editor.getBlock(end.blockId);
		if (
			!first ||
			!last ||
			cursor.offset > first.length() ||
			end.offset > last.length() ||
			(first.id === last.id
				? cursor.offset > end.offset
				: editor.documentState.preorderIndexOf(first.id) >=
					editor.documentState.preorderIndexOf(last.id))
		)
			return null;

		// When both ends survive, reuse the existing tail instead of merging and splitting it again.
		if (
			first.id !== last.id &&
			cursor.offset > 0 &&
			end.offset < last.length() &&
			blocks.length > 1 &&
			canMergeInline(editor, blocks[0]) &&
			canMergeInline(editor, blocks[blocks.length - 1]) &&
			editor.documentState.parentOf(first.id) ===
				editor.documentState.parentOf(last.id)
		) {
			tail = end;
		} else {
			editor.selectTextRange(cursor, end, { origin: "keyboard" });
			editor.deleteSelection({ origin: "user", undoGroup });
			undoGroup = false;
		}
	}
	const placement = buildBlockPlacement(editor, blocks, cursor, tail);
	if (!placement) {
		editor.internals.emit("diagnostic", {
			code: "paste-target-missing",
			level: "warn",
			source: "paste",
			message: "caret block no longer exists; paste dropped",
		});
		return null;
	}
	const { split, ops, caret } = placement;
	if (split) {
		editor.apply(split.ops, {
			origin: "user",
			undoGroup,
			structural: split.structural,
		});
	}
	if (ops.length > 0) {
		// without undoGroup the rest joins the split's undo step
		editor.apply(ops, { origin: "user", undoGroup: !split && undoGroup });
	}

	return caret;
}

/**
 * The first pasted block joins the text before the caret, the last one joins
 * the text after it, and anything in between splits the caret line. An empty
 * caret line without children is replaced unless the first pasted block can
 * fill it in place.
 * Returns null when the caret block no longer exists.
 */
function buildBlockPlacement(
	editor: Editor,
	blocks: PendingBlock[],
	cursor: Point | null,
	end?: Point,
): BlockPlacement | null {
	if (!cursor) {
		return insertBlocks(editor, blocks, "last");
	}
	const line = editor.getBlock(cursor.blockId);
	if (!line) {
		return null;
	}

	// pasted blocks stay in the caret line's container
	const siblings = withParentId(
		blocks,
		editor.documentState.parentOf(line.id),
	);
	const afterLine: Position = {
		after: getLastDescendantBlockId(editor, line.id) ?? line.id,
	};
	if (editor.schema.resolve(line.type)?.content !== "inline") {
		return insertBlocks(editor, siblings, afterLine);
	}
	// a line with children is never replaced; deleting it would drop them
	if (
		cursor.offset === 0 &&
		line.length() === 0 &&
		editor.documentState.childrenOf(line.id).length === 0 &&
		!fillsEmptyLine(editor, blocks[0], line.type)
	) {
		const replaced = insertBlocks(editor, siblings, { before: line.id });
		replaced.ops.push({ type: "delete-block", blockId: line.id });
		return replaced;
	}

	const { offset } = cursor;
	const [first, ...rest] = siblings;
	const mergeFirst = canMergeInline(editor, first);
	const between = mergeFirst ? rest : siblings;

	if (between.length === 0) {
		return {
			split: null,
			ops: inlineContentToOps(first, line.id, offset),
			caret: { blockId: line.id, offset: offset + inlineLength(first) },
		};
	}

	let split: BlockPlacement["split"] = null;
	const ops: DocumentOp[] = [];
	let position: Position = afterLine;
	let tailBlockId: string | null = null;
	if (end) {
		const order = editor.documentState.preorderBlockIds();
		const middle = order.slice(
			order.indexOf(line.id) + 1,
			order.indexOf(end.blockId),
		);
		for (const blockId of middle)
			ops.push({ type: "delete-block", blockId });
		if (offset < line.length())
			ops.push(spliceDeleteOp(line.id, offset, line.length() - offset));
		if (end.offset) ops.push(spliceDeleteOp(end.blockId, 0, end.offset));
		tailBlockId = end.blockId;
		position = { before: tailBlockId };
	} else if (offset < line.length()) {
		if (offset === 0 && !mergeFirst) {
			// nothing stays before the caret, so the whole line is the tail
			position = { before: line.id };
			tailBlockId = line.id;
		} else {
			position = { after: line.id };
			tailBlockId = generateId();
			const recipe = buildSplitBlockRecipe({
				block: line,
				offset,
				newBlockId: tailBlockId,
			});
			split = {
				// the tail is still the caret line, so it keeps its props
				ops: [
					...recipe.ops,
					{
						type: "set-props",
						blockId: tailBlockId,
						props: { ...line.props },
					},
				],
				structural: recipe.structural,
			};
		}
	}
	if (mergeFirst) {
		ops.push(...inlineContentToOps(first, line.id, offset));
	}

	const last = between[between.length - 1];
	if (tailBlockId && canMergeInline(editor, last)) {
		const inserted = insertBlocks(editor, between.slice(0, -1), position);
		ops.push(...inserted.ops, ...inlineContentToOps(last, tailBlockId, 0));
		return {
			split,
			ops,
			caret: { blockId: tailBlockId, offset: inlineLength(last) },
		};
	}

	const inserted = insertBlocks(editor, between, position);
	ops.push(...inserted.ops);
	return { split, ops, caret: inserted.caret };
}

export function insertBlocks(
	editor: Editor,
	blocks: PendingBlock[],
	position: Position,
): BlockPlacement {
	const ops = blocksToOps(blocks, { position });
	const lastBlockId = getLastTopLevelInsertedBlockId(ops);
	const lastBlock = blocks[blocks.length - 1];
	if (!lastBlockId || !lastBlock) {
		return { split: null, ops, caret: null };
	}
	const isInline =
		editor.schema.resolve(lastBlock.type)?.content === "inline";
	return {
		split: null,
		ops,
		caret: isInline
			? { blockId: lastBlockId, offset: inlineLength(lastBlock) }
			: { blockId: lastBlockId },
	};
}

function withParentId(
	blocks: PendingBlock[],
	parentId: string | null,
): PendingBlock[] {
	if (!parentId) {
		return blocks;
	}
	return blocks.map((block) => ({
		...block,
		props: { ...block.props, parentId },
	}));
}

// an empty line keeps its id and props when the first pasted block brings no
// type or props of its own and its content can be written into the line
function fillsEmptyLine(
	editor: Editor,
	block: PendingBlock,
	lineType: string,
): boolean {
	return (
		block.type === lineType &&
		Object.values(block.props).every((value) => value === undefined) &&
		canMergeInline(editor, block)
	);
}

function canMergeInline(editor: Editor, block: PendingBlock): boolean {
	return (
		editor.schema.resolve(block.type)?.content === "inline" &&
		(block.children?.length ?? 0) === 0
	);
}

function inlineLength(block: PendingBlock): number {
	if (block.segments && block.segments.length > 0) {
		return block.segments.reduce(
			(length, segment) =>
				length + (segment.type === "text" ? segment.text.length : 1),
			0,
		);
	}
	return block.content?.length ?? 0;
}

function getLastTopLevelInsertedBlockId(ops: DocumentOp[]): string | null {
	for (let i = ops.length - 1; i >= 0; i--) {
		const op = ops[i];
		if (op.type !== "insert-block") continue;
		if (typeof op.position === "object" && "parent" in op.position)
			continue;
		return op.blockId;
	}
	return null;
}

/** Return the final descendant in block order, or null when the parent has none. */
export function getLastDescendantBlockId(
	editor: Editor,
	parentBlockId: string,
): string | null {
	const blockOrder = editor.documentState.blockOrder;
	let lastDescendantBlockId: string | null = null;

	for (const blockId of blockOrder) {
		if (isDescendantOf(editor, blockId, parentBlockId)) {
			lastDescendantBlockId = blockId;
		}
	}

	return lastDescendantBlockId;
}

function isDescendantOf(
	editor: Editor,
	blockId: string,
	ancestorBlockId: string,
): boolean {
	let currentParentId = editor.documentState.parentOf(blockId);
	while (currentParentId) {
		if (currentParentId === ancestorBlockId) {
			return true;
		}
		currentParentId = editor.documentState.parentOf(currentParentId);
	}
	return false;
}
