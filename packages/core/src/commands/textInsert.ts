import type { BlockHandle, CommandResult, Editor } from "@input/pen-types";

import { getTextSelectionSlices, isCollapsed } from "../selection/helpers";
import { supportsInlineMarks } from "../schema/fieldEditorCapabilities";
import { applyTextReplacement } from "./rangeReplace";
import type { InsertTextParam, ToggleMarkParam } from "./textParams";

export function handleInsertText(
	editor: Editor,
	param: InsertTextParam,
): CommandResult | false {
	const selection = editor.selection;
	if (!selection || selection.type !== "text") {
		return false;
	}
	return applyTextReplacement(
		editor,
		selection,
		param.text,
		undefined,
		param.marks,
	);
}

export function handleInsertLineBreak(editor: Editor): CommandResult | false {
	return handleInsertText(editor, { text: "\n" });
}

/**
 * Formats the current text selection with `param.mark`: the logic behind
 * `pen.toggleMark`, without the command registry, so a command handler can
 * call it (D3). A `value` of `undefined` toggles, removing the mark only when
 * every selected character carries it. Returns false when the selection is
 * collapsed or nothing in it can carry the mark.
 */
export function toggleSelectionMark(
	editor: Editor,
	param: ToggleMarkParam,
): boolean {
	const selection = editor.selection;
	if (!selection || selection.type !== "text") {
		return false;
	}
	if (!editor.schema.resolveInline(param.mark)) {
		return false;
	}
	if (isCollapsed(selection)) {
		return false;
	}

	const segments = getTextSelectionSlices(editor, selection).filter(
		({ block, from, to }) =>
			from < to && supportsInlineMarks(editor.schema.resolve(block.type)),
	);
	if (!segments.length) return false;

	let value = param.value;
	if (value === undefined) {
		const marked = segments.every(({ block, from, to }) =>
			hasMarkInRange(block, from, to, param.mark),
		);
		value = marked ? null : true;
	}
	editor.apply(
		segments.map(({ block, from, to }) => ({
			type: "format-text" as const,
			blockId: block.id,
			from,
			to,
			marks: { [param.mark]: value },
		})),
	);
	return true;
}

function hasMarkInRange(
	block: BlockHandle,
	start: number,
	end: number,
	mark: string,
): boolean {
	let offset = 0;
	let covered = false;
	for (const delta of block.inlineDeltas()) {
		const length =
			typeof delta.insert === "string" ? delta.insert.length : 1;
		const segStart = offset;
		const segEnd = offset + length;
		offset = segEnd;
		if (segEnd <= start || segStart >= end) {
			continue;
		}
		covered = true;
		if (!delta.attributes?.[mark]) {
			return false;
		}
	}
	return covered;
}
