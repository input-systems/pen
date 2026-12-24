import {
	generateId,
	type DocumentOp,
	type Editor,
	type Point,
	type Position,
	type TextSelection,
} from "@input/pen-types";
import { placeBlocksAtCaret, insertBlocks } from "./blockPlacement";
import type { PendingBlock } from "../importerUtils";
import { usesInlineTextSelection } from "../schema/fieldEditorCapabilities";
import { isStandaloneDocument } from "../editor/documentSession";
import { documentOrderedTextPoints } from "../selection/helpers";
import {
	buildSplitBlockRecipe,
	spliceInsertOp,
	spliceDeleteOp,
} from "./recipes";

type ImageRange = Pick<TextSelection, "anchor" | "focus">;
type ImageProps = { src: string; alt?: string };

function imageTarget(editor: Editor) {
	const selection = editor.selection;
	if (selection?.type === "text") {
		const points = documentOrderedTextPoints(editor, selection);
		if (!points) return null;
		return { anchor: points.start, focus: points.end };
	}
	if (selection && selection.type !== "block") return null;
	if (selection) {
		const ids = [...selection.blockIds].sort(
			(a, b) =>
				editor.documentState.rootBlockIndexOf(a) -
				editor.documentState.rootBlockIndexOf(b),
		);
		const first = editor.getBlock(ids[0] ?? "");
		const last = editor.getBlock(ids[ids.length - 1] ?? "");
		if (
			!first ||
			!last ||
			editor.documentState.rootBlockIndexOf(last.id) -
				editor.documentState.rootBlockIndexOf(first.id) +
				1 !==
				ids.length
		)
			return null;
		return {
			anchor: { blockId: first.id, offset: 0 },
			focus: {
				blockId: last.id,
				offset: last.type === "image" ? 1 : last.length(),
			},
		};
	}
	const block = editor.firstBlock();
	if (!block) return null;
	const anchor = {
		blockId: block.id,
		offset: block.type === "image" ? 1 : block.length(),
	};
	return { anchor, focus: anchor };
}

function rangeBlocks(editor: Editor, { anchor, focus }: ImageRange) {
	const roots = editor.documentState.rootBlockIds();
	const from = roots.indexOf(anchor.blockId);
	const to = roots.indexOf(focus.blockId);
	if (from < 0 || from > to) return [];
	return roots.slice(from, to + 1);
}

function imageEditTarget(editor: Editor, { anchor, focus }: ImageRange) {
	const block = editor.getBlock(anchor.blockId);
	const end = editor.getBlock(focus.blockId);
	if (!block || !end || !editor.schema.resolve("image")) return null;
	for (const [target, point] of [
		[block, anchor],
		[end, focus],
	] as const) {
		const image = target.type === "image";
		if (
			editor.documentState.parentOf(target.id) !== null ||
			(!image &&
				!usesInlineTextSelection(editor.schema.resolve(target.type))) ||
			!Number.isInteger(point.offset) ||
			point.offset < 0 ||
			point.offset > (image ? 1 : target.length())
		)
			return null;
	}
	if (block.id === end.id && anchor.offset > focus.offset) return null;
	let hasImage = block.type === "image";
	if (block.id !== end.id) {
		const covered = rangeBlocks(editor, { anchor, focus });
		if (!covered.length) return null;
		for (const id of covered) {
			const item = editor.getBlock(id);
			if (!item || editor.documentState.childrenOf(id).length > 0)
				return null;
			if (item.type === "image") hasImage = true;
			else if (!usesInlineTextSelection(editor.schema.resolve(item.type)))
				return null;
		}
	}
	return { block, end, hasImage };
}

/** Capture before asynchronous file reads. Follow a caret, but never replace changed content. */
export function prepareImageInsertion(
	editor: Editor,
	range: ImageRange | null = imageTarget(editor),
): ((images: readonly ImageProps[]) => boolean) | null {
	if (!range || !imageEditTarget(editor, range)) return null;
	const { anchor, focus } = range;
	const scope = editor.documentScope;
	if (
		anchor.blockId === focus.blockId &&
		anchor.offset === focus.offset &&
		editor.getBlock(anchor.blockId)?.type !== "image"
	) {
		// A split can leave an anchor in the truncated paragraph (AN14).
		const structure = editor.documentState.generation;
		const revision = editor.getBlockRevision(anchor.blockId);
		const cursor = editor.anchors.create(anchor, -1);
		if (!cursor) return null;
		return (images) => {
			if (
				editor.documentScope !== scope ||
				(editor.documentState.generation !== structure &&
					editor.getBlockRevision(anchor.blockId) !== revision)
			)
				return false;
			const point = editor.anchors.resolve(cursor);
			return (
				!!point &&
				applyImageEdit(
					editor,
					{ anchor: point, focus: point },
					{ images },
				)
			);
		};
	}
	const ids = rangeBlocks(editor, range);
	if (!ids.length) return null;
	const revisions = ids.map((id) => editor.getBlockRevision(id));
	return (images) => {
		if (editor.documentScope !== scope) return false;
		const current = rangeBlocks(editor, range);
		if (
			current.length !== ids.length ||
			current.some(
				(id, i) =>
					id !== ids[i] ||
					editor.getBlockRevision(id) !== revisions[i],
			)
		)
			return false;
		return applyImageEdit(editor, range, { images });
	};
}

function caret(editor: Editor, blockId: string, offset = 0) {
	const point = { blockId, offset };
	editor.selectTextRange(point, point, { origin: "keyboard" });
}

/** Replace an ordered range in one undoable edit. Native callers supply revision-mapped points. */
export function applyImageEdit(
	editor: Editor,
	{ anchor, focus }: ImageRange,
	input:
		| { images: readonly ImageProps[] }
		| { moveImage: string }
		| { text: string }
		| { blocks: PendingBlock[] },
): boolean {
	const target = imageEditTarget(editor, { anchor, focus });
	if (!target) return false;
	const { block, end, hasImage } = target;
	if ("blocks" in input) {
		if (!input.blocks.length || !hasImage) return false;
		// Text endpoints need the intact range so the last pasted line joins the suffix.
		const point =
			block.type === "image" || end.type === "image"
				? pasteAtImageEndpoint(editor, anchor, focus, input.blocks)
				: placeBlocksAtCaret(editor, input.blocks, anchor, {
						end: focus,
						undoGroup: true,
					});
		if (!point) return false;
		caret(editor, point.blockId, point.offset);
		return true;
	}
	if ("text" in input) {
		if (block.id === focus.blockId && block.type !== "image") return false;
		return replaceImage(editor, anchor, focus, input.text);
	}
	if ("images" in input && !input.images.length) return false;
	const move = "moveImage" in input ? input.moveImage : undefined;
	const selection = editor.selection;
	const current =
		selection?.type === "text"
			? documentOrderedTextPoints(editor, selection)
			: null;
	const keepSelection =
		!move &&
		current &&
		(current.start.blockId !== anchor.blockId ||
			current.start.offset !== anchor.offset ||
			current.end.blockId !== focus.blockId ||
			current.end.offset !== focus.offset);
	if (
		move &&
		(anchor.blockId !== focus.blockId ||
			anchor.offset !== focus.offset ||
			move === block.id ||
			editor.documentState.parentOf(move) !== null ||
			editor.getBlock(move)?.type !== "image")
	)
		return false;
	const ops: DocumentOp[] = [];
	let position: Position = { before: block.id };
	let tail: string | undefined;
	let split: ReturnType<typeof buildSplitBlockRecipe> | undefined;
	const remove: DocumentOp[] = [];
	if (anchor.blockId !== focus.blockId) {
		const range = trimSelection(editor, anchor, focus, "image");
		if (!range) return false;
		remove.push(...range.ops);
		if (anchor.offset > 0) position = { after: block.id };
		if (range.right) tail = range.right;
	} else if (block.type === "image") {
		if (anchor.offset === 1) position = { after: block.id };
		else if (focus.offset === 1)
			remove.push({ type: "delete-block", blockId: block.id });
	} else {
		if (focus.offset > anchor.offset)
			ops.push(
				spliceDeleteOp(
					block.id,
					anchor.offset,
					focus.offset - anchor.offset,
				),
			);
		if (anchor.offset === 0) tail = block.id;
		else {
			position = { after: block.id };
			// A split copies its suffix (COL4). In shared documents a peer can
			// still edit the original, so keep its text together above the photo.
			const { documentSession, crdtDoc, awareness } = editor.internals;
			if (
				focus.offset < block.length() &&
				!awareness &&
				isStandaloneDocument(documentSession, crdtDoc)
			) {
				tail = generateId();
				split = buildSplitBlockRecipe({
					block,
					offset: focus.offset,
					newBlockId: tail,
				});
				ops.unshift(...split.ops, {
					type: "set-props",
					blockId: tail,
					props: { ...block.props },
				});
			}
		}
	}
	let last: string | undefined;
	if ("moveImage" in input) {
		last = input.moveImage;
		ops.push({ type: "move-block", blockId: last, position });
	} else {
		for (const props of input.images) {
			last = generateId();
			ops.push({
				type: "insert-block",
				blockId: last,
				blockType: "image",
				props,
				position,
			});
			position = { after: last };
		}
	}
	if (!last) return false;
	if (!tail && !move) {
		const ids = editor.documentState.rootBlockIds();
		const nextId = ids[ids.indexOf(focus.blockId) + 1];
		const next = nextId && editor.getBlock(nextId);
		if (next && usesInlineTextSelection(editor.schema.resolve(next.type)))
			tail = next.id;
		else {
			tail = generateId();
			ops.push({
				type: "insert-block",
				blockId: tail,
				blockType: "paragraph",
				props: {},
				position: { after: last },
			});
		}
	}
	const generation = editor.documentState.generation;
	editor.apply([...ops, ...remove], {
		origin: "user",
		undoGroup: true,
		structural: split?.structural,
	});
	editor.undoManager.stopCapturing();
	if (
		editor.documentState.generation === generation ||
		!editor.getBlock(last)
	)
		return false;
	if (
		ops.some(
			(op) =>
				op.type === "insert-block" &&
				op.blockType === "image" &&
				!editor.getBlock(op.blockId),
		)
	)
		return false;
	if (!keepSelection) {
		if (tail) caret(editor, tail);
		else editor.selectBlock(last);
	}
	return true;
}

function trimSelection(
	editor: Editor,
	anchor: Point,
	focus: Point,
	replacement: "text" | "image",
) {
	const order = editor.documentState.rootBlockIds();
	const from = order.indexOf(anchor.blockId);
	const to = order.indexOf(focus.blockId);
	const first = editor.getBlock(anchor.blockId);
	const last = editor.getBlock(focus.blockId);
	if (!first || !last || from < 0 || from >= to) return null;
	const covered = order.slice(from, to + 1);
	const ops: DocumentOp[] = covered
		.slice(1, -1)
		.map((blockId) => ({ type: "delete-block", blockId }));
	const keepFirst =
		first.type !== "image" && (anchor.offset > 0 || replacement === "text");
	const left = keepFirst ? first.id : undefined;
	const right = last.type === "image" ? undefined : last.id;
	if (left) {
		if (anchor.offset < first.length())
			ops.push(
				spliceDeleteOp(
					left,
					anchor.offset,
					first.length() - anchor.offset,
				),
			);
	} else if (!anchor.offset)
		ops.push({ type: "delete-block", blockId: first.id });
	if (right) {
		if (focus.offset) ops.push(spliceDeleteOp(right, 0, focus.offset));
	} else if (focus.offset)
		ops.push({ type: "delete-block", blockId: last.id });
	return { ops, left, right };
}

function applyReplacement(editor: Editor, ops: DocumentOp[]) {
	let applied = false;
	const off = editor.on("commit", () => {
		applied = true;
	});
	try {
		editor.apply(ops, { origin: "user", undoGroup: true });
		return applied;
	} finally {
		off();
		editor.undoManager.stopCapturing();
	}
}

function pasteAtImageEndpoint(
	editor: Editor,
	anchor: Point,
	focus: Point,
	blocks: PendingBlock[],
) {
	const single = anchor.blockId === focus.blockId;
	const range = single ? null : trimSelection(editor, anchor, focus, "text");
	if (!single && !range) return null;
	const ops = range?.ops ?? [];
	if (single && anchor.offset < focus.offset)
		ops.push({ type: "delete-block", blockId: anchor.blockId });
	const target = range?.left ?? range?.right;
	if (target) {
		if (ops.length) editor.apply(ops, { origin: "user", undoGroup: true });
		return placeBlocksAtCaret(
			editor,
			blocks,
			{ blockId: target, offset: range?.left ? anchor.offset : 0 },
			{ undoGroup: !ops.length },
		);
	}
	const position =
		anchor.offset === 0
			? { before: anchor.blockId }
			: { after: anchor.blockId };
	const placement = insertBlocks(editor, blocks, position);
	if (
		!placement.caret ||
		!applyReplacement(editor, [...placement.ops, ...ops])
	)
		return null;
	return placement.caret;
}

function replaceAcrossImage(
	editor: Editor,
	anchor: Point,
	focus: Point,
	text: string,
) {
	const range = trimSelection(editor, anchor, focus, "text");
	if (!range) return false;
	const { ops, left, right } = range;
	if (!text && ops.length === 0) {
		// Backspace at a paragraph boundary selects the adjacent photo first.
		editor.selectBlock(left ? focus.blockId : anchor.blockId);
		return true;
	}
	const lines = text.split("\n");
	let position: Position =
		anchor.offset === 0
			? { before: anchor.blockId }
			: { after: anchor.blockId };
	const insert: DocumentOp[] = [];
	let target: Point | undefined;
	for (const [index, line] of lines.entries()) {
		const existing =
			index === 0 && left
				? left
				: index === lines.length - 1
					? right
					: undefined;
		const blockId = existing ?? generateId();
		if (!existing)
			insert.push({
				type: "insert-block",
				blockId,
				blockType: "paragraph",
				props: {},
				position,
			});
		const offset = blockId === left ? anchor.offset : 0;
		if (line) ops.push(spliceInsertOp(blockId, offset, line));
		target = { blockId, offset: offset + line.length };
		position = { after: blockId };
	}
	if (!target) return false;
	if (!applyReplacement(editor, [...insert, ...ops])) return false;
	caret(editor, target.blockId, target.offset);
	return true;
}

function replaceImage(
	editor: Editor,
	anchor: Point,
	focus: Point,
	text: string,
) {
	if (text.includes("\uFFFC")) return false;
	if (anchor.blockId !== focus.blockId)
		return replaceAcrossImage(editor, anchor, focus, text);
	const blockId = anchor.blockId;
	const ops: DocumentOp[] = [];
	const deleting = anchor.offset === 0 && focus.offset === 1;
	const order = editor.documentState.rootBlockIds();
	const index = order.indexOf(blockId);
	if (index < 0) return false;
	const neighbor = (id: string | undefined) => {
		const block = id && editor.getBlock(id);
		return block &&
			(block.type === "image" ||
				usesInlineTextSelection(editor.schema.resolve(block.type)))
			? block.id
			: undefined;
	};
	let target = neighbor(order[index + 1]) ?? neighbor(order[index - 1]);
	let offset =
		target === order[index - 1] && target
			? (editor.getBlock(target)?.length() ?? 0)
			: 0;
	if (text || !target) {
		let position: Position =
			anchor.offset === 0 ? { before: blockId } : { after: blockId };
		const lines = text === "\n" ? [""] : text.split("\n");
		for (const line of lines) {
			target = generateId();
			ops.push({
				type: "insert-block",
				blockId: target,
				blockType: "paragraph",
				props: {},
				position,
			});
			if (line) ops.push(spliceInsertOp(target, 0, line));
			position = { after: target };
			offset = line.length;
		}
	}
	if (deleting) ops.push({ type: "delete-block", blockId });
	if (!ops.length || !target) return false;
	if (!applyReplacement(editor, ops)) return false;
	if (editor.getBlock(target)?.type === "image") editor.selectBlock(target);
	else caret(editor, target, offset);
	return true;
}
