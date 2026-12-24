import { placeBlocksAtCaret, type PendingBlock } from "@input/pen-core";
import type { Editor } from "@input/pen-types";
import type { FieldEditorTransferController } from "./controller";
import type { TransferCursorContext } from "./transferSelection";
import { originForTransfer } from "./selectionReader";

/**
 * Pastes blocks at the caret (IOP9) and places the caret after them.
 */
export function pasteBlocksAtCaret(
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	blocks: PendingBlock[],
	cursor: TransferCursorContext | null,
	options: { undoGroup: boolean },
): void {
	const caret = placeBlocksAtCaret(editor, blocks, cursor, options);
	if (caret?.offset !== undefined) {
		fieldEditor.activateTextSelection(
			caret.blockId,
			caret.offset,
			caret.offset,
			{ origin: originForTransfer(fieldEditor) },
		);
	} else if (caret) {
		editor.selectBlock(caret.blockId, {
			origin: originForTransfer(fieldEditor),
		});
	}
}
