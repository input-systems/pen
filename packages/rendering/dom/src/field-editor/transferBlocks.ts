import type { Editor } from "@input/pen-types";
import type { PendingBlock } from "@input/pen-core";
import type { FieldEditorTransferController } from "./controller";
import type { Delta, PenBlock } from "../utils/clipboardPayload";
import type { TransferCursorContext } from "./transferSelection";
import { pasteBlocksAtCaret } from "./transferBlockPlacement";
import { deltasToPlainText } from "../utils/clipboardSerialization";

export function pasteBlocks(
	blocks: PenBlock[],
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	cursor: TransferCursorContext | null,
	options?: { undoGroup?: boolean },
): void {
	const valid = blocks.filter(
		(block) =>
			block &&
			typeof block === "object" &&
			block.type &&
			editor.schema.resolve(block.type),
	);
	if (valid.length === 0) return;

	const single = valid.length === 1 ? valid[0] : null;
	const singleSchema = single?.type
		? editor.schema.resolve(single.type)
		: null;
	const singleIsPartialInline =
		single &&
		singleSchema?.content === "inline" &&
		(Array.isArray(single.deltas) || typeof single.content === "string") &&
		single.isPartial;

	if (singleIsPartialInline && cursor?.isInline) {
		const deltas = getPenBlockInlineDeltas(single);
		if (deltas.length > 0) {
			pasteInlineFragment(editor, fieldEditor, deltas, cursor, options);
			return;
		}
		if (typeof single.content === "string") {
			pasteInlineText(
				editor,
				fieldEditor,
				single.content,
				cursor,
				options,
			);
		}
		return;
	}

	pasteBlocksAtCaret(editor, fieldEditor, valid.map(toPendingBlock), cursor, {
		undoGroup: options?.undoGroup !== false,
	});
}

export function pasteInlineText(
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	text: string,
	cursor: TransferCursorContext | null,
	options?: { undoGroup?: boolean },
): void {
	if (!cursor?.isInline) return;

	const lines = text
		.split(/\r?\n/)
		.map((line) => ({ type: cursor.blockType, props: {}, content: line }));
	pasteBlocksAtCaret(editor, fieldEditor, lines, cursor, {
		undoGroup: options?.undoGroup !== false,
	});
}

function pasteInlineFragment(
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	deltas: Delta[],
	cursor: TransferCursorContext | null,
	options?: { undoGroup?: boolean },
): void {
	if (!cursor?.isInline) return;

	if (!hasStructuredDeltas(deltas)) {
		pasteInlineText(
			editor,
			fieldEditor,
			deltasToPlainText(deltas),
			cursor,
			options,
		);
		return;
	}

	// A partial fragment fills the current line, even on an empty heading.
	pasteBlocksAtCaret(
		editor,
		fieldEditor,
		[
			{
				type: cursor.blockType,
				props: {},
				segments: deltas.map(deltaToSegment),
			},
		],
		cursor,
		{ undoGroup: options?.undoGroup !== false },
	);
}

function getPenBlockInlineDeltas(block: PenBlock): Delta[] {
	if (Array.isArray(block.deltas)) {
		const deltas = block.deltas.filter(isClipboardInlineDelta);
		if (deltas.length > 0) return deltas;
	}

	if (typeof block.content === "string" && block.content.length > 0) {
		return [{ insert: block.content }];
	}

	return [];
}

function hasStructuredDeltas(deltas: Delta[]): boolean {
	return deltas.some((delta) => {
		if (isEmbedInsert(delta.insert)) {
			return true;
		}
		return !!delta.attributes && Object.keys(delta.attributes).length > 0;
	});
}

function isEmbedInsert(
	insert: Delta["insert"],
): insert is { type: string; props?: Record<string, unknown> } {
	return (
		typeof insert === "object" &&
		insert !== null &&
		typeof insert.type === "string" &&
		insert.type.length > 0
	);
}

function isClipboardInlineDelta(delta: Delta): boolean {
	if (!delta || typeof delta !== "object") {
		return false;
	}
	if (typeof delta.insert === "string") {
		return delta.insert.length > 0;
	}
	return isEmbedInsert(delta.insert);
}

function toPendingBlock(block: PenBlock): PendingBlock {
	return {
		type: block.type,
		props: block.props ?? {},
		segments: getPenBlockInlineDeltas(block).map(deltaToSegment),
		children: block.children?.map(toPendingBlock),
	};
}

function deltaToSegment(
	delta: Delta,
): NonNullable<PendingBlock["segments"]>[number] {
	if (typeof delta.insert === "string") {
		return {
			type: "text",
			text: delta.insert,
			attributes: delta.attributes,
		};
	}
	return {
		type: "node",
		nodeType: delta.insert.type,
		props: delta.insert.props,
		attributes: delta.attributes,
	};
}
