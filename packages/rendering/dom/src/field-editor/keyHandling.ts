import {
	caretDown,
	caretLeft,
	caretRight,
	caretUp,
	getInlineCompletionController,
	isCollapsed,
	isMultiBlock,
	selectAll,
} from "@input/pen-core";
import type { Editor } from "@input/pen-types";
import type { FieldEditorKeyboardController } from "./controller";
import {
	dispatchEditorCommand,
	keymapContextFromSelection,
	syncEditorTextSelection,
} from "./commandDispatch";
import type { SelectionRange } from "./commands";
import { getAutocompleteController } from "../utils/autocompleteController";
import { markForAccelerator, reportCellMarkDecline } from "./cellMarkDecline";
import {
	dispatchKeymapEvent,
	documentCommands,
	historyCommands,
} from "./keymap";
import { closestDomElement } from "../utils/domNodes";
import { resolveEditedCellText } from "./selectionReader";
import {
	ensureLineEdgeMeasure,
	isNavigationSelectionKey,
} from "./contenteditableDomHelpers";

interface FieldKeyInput {
	event: KeyboardEvent;
	editor: Editor;
	fieldEditor: FieldEditorKeyboardController;
	ytext: {
		length: number;
		toString(): string;
		toDelta(): Array<{ insert?: string | Record<string, unknown> }>;
		insert(offset: number, text: string): void;
		delete(offset: number, length: number): void;
	};
	range: SelectionRange | null;
}

export function handleFieldEditorKeyDown(options: FieldKeyInput): boolean {
	const { event, editor, fieldEditor } = options;
	const blockId = fieldEditor.focusBlockId;
	if (!blockId || event.defaultPrevented) return false;
	if (event.isComposing || fieldEditor.isComposing) {
		// C1: Escape can dismiss an extension without syncing the composing
		// range or cancelling the IME's own key.
		return dispatchKeymapEvent(editor, event, { composing: true });
	}
	const handled = dispatchFieldKey(options, blockId);
	if (handled && !event.defaultPrevented) event.preventDefault();
	return handled;
}

function dispatchFieldKey(options: FieldKeyInput, blockId: string): boolean {
	const { event, editor, fieldEditor, range } = options;
	const autocomplete = getAutocompleteController(editor);

	if (shouldDismissAutocompleteOnKeyDown(event, autocomplete)) {
		autocomplete?.dismiss("typing");
	}

	if (fieldEditor.activeCellCoord) {
		const tableHandled = handleTableCellKey(
			event,
			editor,
			fieldEditor,
			range,
		);
		if (tableHandled !== null) {
			return tableHandled;
		}
	}

	prepareFieldSelection(editor, event, blockId, range);
	return dispatchFieldShortcut(options, autocomplete);
}

function prepareFieldSelection(
	editor: Editor,
	event: KeyboardEvent,
	blockId: string,
	range: SelectionRange | null,
): void {
	if (range && editor.selection?.type !== "cell") {
		syncEditorTextSelection(editor, blockId, range);
	}

	const keyDocument =
		closestDomElement(event.target)?.ownerDocument ??
		(typeof document === "undefined" ? null : document);
	if (keyDocument) {
		ensureLineEdgeMeasure(editor, keyDocument);
	}
}

function dispatchFieldShortcut(
	{ editor, event, fieldEditor }: FieldKeyInput,
	autocomplete: ReturnType<typeof getAutocompleteController>,
): boolean {
	// K5: a visible ghost owns Tab. Shift-Tab tries the keymap first.
	const tab = isTabOrShiftTab(event);
	if (tab && !event.shiftKey) {
		const accepted = acceptVisibleInlineCompletion(
			event,
			editor,
			fieldEditor,
			autocomplete,
		);
		if (accepted !== null) return accepted;
	}

	const handled = dispatchKeymapEvent(editor, event, {
		fieldEditor,
		composing: false,
		context: keymapContextFromSelection(
			editor.selection,
			!!fieldEditor.activeCellCoord,
		),
	});
	if (handled) return true;

	if (tab) {
		const accepted = acceptVisibleInlineCompletion(
			event,
			editor,
			fieldEditor,
			autocomplete,
		);
		if (accepted !== null) return accepted;
		return (
			!event.shiftKey &&
			autocomplete?.request({ explicit: true }) === true
		);
	}

	return consumesUnboundKey(editor, event, fieldEditor);
}

function consumesUnboundKey(
	editor: Editor,
	event: KeyboardEvent,
	fieldEditor: FieldEditorKeyboardController,
): boolean {
	if (
		fieldEditor.activeCellCoord &&
		declineCellMarkAccelerator(editor, event)
	)
		return true;
	return isNavigationSelectionKey(event);
}

function isTabOrShiftTab(event: KeyboardEvent): boolean {
	return (
		event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey
	);
}

/** Returns null when no inline completion is visible, so the key falls through. */
function acceptVisibleInlineCompletion(
	event: KeyboardEvent,
	editor: Editor,
	fieldEditor: FieldEditorKeyboardController,
	autocomplete: ReturnType<typeof getAutocompleteController>,
): boolean | null {
	const inlineCompletion = getInlineCompletionController(editor);
	if (!inlineCompletion?.hasVisibleSuggestion()) {
		return null;
	}
	event.preventDefault();
	if (autocomplete?.hasVisibleSuggestion()) {
		return autocomplete.acceptVisibleSuggestion();
	}
	const accepted = inlineCompletion.acceptSuggestion();
	if (accepted) {
		syncAcceptedInlineCompletionSelection(editor, fieldEditor);
	}
	return accepted;
}

function handleTableCellKey(
	event: KeyboardEvent,
	editor: Editor,
	fieldEditor: FieldEditorKeyboardController,
	range: SelectionRange | null,
): boolean | null {
	if (
		event.key === "Tab" &&
		!event.metaKey &&
		!event.ctrlKey &&
		!event.altKey
	) {
		event.preventDefault();
		const coord = fieldEditor.activeCellCoord;
		if (!coord) return true;
		const block = editor.getBlock(coord.blockId);
		if (block) {
			const table = block.as("table");
			const rowCount = table?.tableRowCount() ?? 0;
			const colCount = table?.tableColumnCount() ?? 0;
			let nextRow = coord.row;
			let nextCol = coord.col;

			if (event.shiftKey) {
				nextCol--;
				if (nextCol < 0) {
					nextRow--;
					nextCol = colCount - 1;
				}
				if (nextRow < 0) {
					nextRow = 0;
					nextCol = 0;
				}
			} else {
				nextCol++;
				if (nextCol >= colCount) {
					nextRow++;
					nextCol = 0;
				}
				if (nextRow >= rowCount) {
					nextRow = rowCount - 1;
					nextCol = colCount - 1;
				}
			}

			fieldEditor.activateCell(coord.blockId, nextRow, nextCol);
		}
		return true;
	}

	if (
		event.key === "Enter" &&
		!event.shiftKey &&
		!event.metaKey &&
		!event.ctrlKey &&
		!event.altKey
	) {
		event.preventDefault();
		const coord = fieldEditor.activeCellCoord;
		if (!coord) return true;
		const block = editor.getBlock(coord.blockId);
		if (block) {
			const rowCount = block.as("table")?.tableRowCount() ?? 0;
			const nextRow = Math.min(coord.row + 1, rowCount - 1);
			fieldEditor.activateCell(coord.blockId, nextRow, coord.col);
		}
		return true;
	}

	if (
		isCellArrowKey(event.key) &&
		!event.metaKey &&
		!event.ctrlKey &&
		!event.altKey
	) {
		const coord = fieldEditor.activeCellCoord;
		if (!coord) {
			return true;
		}
		const command = caretCommandForCellArrow(event.key);
		// T6 moves `CellSelection.text`; a cell with no caret in the record
		// takes the field's before the motion.
		if (
			range &&
			!resolveEditedCellText(editor.selection, coord.blockId, coord)
		) {
			fieldEditor.syncCellTextSelection?.(
				coord,
				range.start,
				range.end,
				"keyboard",
			);
		}
		const handled = dispatchEditorCommand(
			editor,
			command,
			{ extend: event.shiftKey },
			{ origin: "user", fromKeymap: true },
		);
		if (!handled) {
			return false;
		}
		event.preventDefault();
		return true;
	}

	return null;
}

/**
 * FE6: a mark accelerator nothing else claimed inside an edited cell fails
 * closed here, on the keydown every engine delivers. Leaving it to the
 * engine's `formatBold` beforeinput made the decline engine-dependent:
 * Firefox never produces that event, and WebKit only does when the host app
 * maps the key equivalent to a bold command (Safari's Format menu does; a
 * bare WKWebView such as Playwright's does not). Preventing the default also
 * keeps Chromium from following with a native `formatBold` that would
 * report the same decline twice.
 */
function declineCellMarkAccelerator(
	editor: Editor,
	event: KeyboardEvent,
): boolean {
	if (event.defaultPrevented || event.isComposing === true) {
		return false;
	}
	const mark = markForAccelerator(event);
	if (!mark) {
		return false;
	}
	event.preventDefault();
	reportCellMarkDecline(editor, mark);
	return true;
}

type CellArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

function isCellArrowKey(key: string): key is CellArrowKey {
	return (
		key === "ArrowLeft" ||
		key === "ArrowRight" ||
		key === "ArrowUp" ||
		key === "ArrowDown"
	);
}

function caretCommandForCellArrow(key: CellArrowKey) {
	switch (key) {
		case "ArrowLeft":
			return caretLeft;
		case "ArrowRight":
			return caretRight;
		case "ArrowUp":
			return caretUp;
		case "ArrowDown":
			return caretDown;
		default: {
			const _exhaustive: never = key;
			return _exhaustive;
		}
	}
}

function syncAcceptedInlineCompletionSelection(
	editor: Editor,
	fieldEditor: FieldEditorKeyboardController,
): void {
	const selection = editor.selection;
	if (
		selection?.type !== "text" ||
		!isCollapsed(selection) ||
		isMultiBlock(selection)
	) {
		return;
	}

	const blockId = selection.focus.blockId;
	const offset = selection.focus.offset;
	if (typeof fieldEditor.commitProgrammaticTextSelection === "function") {
		fieldEditor.commitProgrammaticTextSelection(blockId, offset, offset, {
			origin: "keyboard",
		});
		return;
	}

	fieldEditor.activateTextSelection(blockId, offset, offset, {
		origin: "keyboard",
	});
}

function shouldDismissAutocompleteOnKeyDown(
	event: KeyboardEvent,
	autocomplete: ReturnType<typeof getAutocompleteController>,
): boolean {
	if (!autocomplete?.hasVisibleSuggestion()) {
		return false;
	}
	if (event.metaKey || event.ctrlKey || event.altKey) {
		return false;
	}
	return (
		event.key.length === 1 ||
		event.key === "Backspace" ||
		event.key === "Delete" ||
		event.key === "Enter"
	);
}

export function handleEditorKeyBindings(
	editor: Editor,
	event: KeyboardEvent,
	options?: { includeSelectAll?: boolean },
): boolean {
	return dispatchKeymapEvent(editor, event, {
		composing: event.isComposing,
		commands:
			options?.includeSelectAll === false
				? historyCommands
				: documentCommands,
	});
}

export function handleSelectAllShortcut(
	editor: Editor,
	event: KeyboardEvent,
	fieldEditor?: FieldEditorKeyboardController,
): boolean {
	return dispatchKeymapEvent(editor, event, {
		composing: event.isComposing,
		commands: [selectAll],
		fieldEditor,
		requireDefault: true,
	});
}

export function handleHistoryShortcut(
	editor: Editor,
	event: KeyboardEvent,
): boolean {
	return dispatchKeymapEvent(editor, event, {
		composing: event.isComposing,
		commands: historyCommands,
		requireDefault: true,
	});
}
