import {
	deepEqual,
	getTextSelectionSlices,
	isCollapsed,
	renderSelectionTargetText,
	sliceInlineDeltas,
} from "@input/pen-core";
import type {
	BlockHandle,
	Editor,
	InlineDelta,
	SelectionState,
	TextSelection,
} from "@input/pen-types";

export function createSelectionSignature(
	selection: SelectionState,
): string | null {
	if (!selection) {
		return null;
	}
	if (selection.type === "text") {
		return [
			"text",
			selection.anchor.blockId,
			selection.anchor.offset,
			selection.focus.blockId,
			selection.focus.offset,
			String(isCollapsed(selection)),
		].join(":");
	}
	if (selection.type === "block") {
		return `block:${selection.blockIds.join(",")}`;
	}
	if (selection.type === "cell") {
		return [
			"cell",
			selection.blockId,
			selection.anchor.row,
			selection.anchor.col,
			selection.head.row,
			selection.head.col,
		].join(":");
	}
	return selection.type;
}

function isDeleted(delta: InlineDelta): boolean {
	const suggestion = delta.attributes?.suggestion as
		{ action?: string } | undefined;
	return suggestion?.action === "delete";
}

function selectedTextDeltas(editor: Editor, selection: TextSelection) {
	return getTextSelectionSlices(editor, selection).map(
		({ block, from, to }) =>
			sliceInlineDeltas(block.inlineDeltas(), from, to).filter(
				(delta) =>
					typeof delta.insert === "string" && !isDeleted(delta),
			),
	);
}

export function resolveSelectionText(
	editor: Editor,
	selection: TextSelection,
): string {
	return renderSelectionTargetText(editor, selection, { resolved: true });
}

export function resolveCommonSelectionMarks(
	editor: Editor,
	selection: TextSelection,
): Record<string, unknown> | undefined {
	let common: Record<string, unknown> | undefined;
	for (const deltas of selectedTextDeltas(editor, selection)) {
		for (const delta of deltas) {
			const marks = resolveUserMarks(editor, delta.attributes);
			if (!common) common = marks;
			else {
				for (const [type, value] of Object.entries(common)) {
					if (!deepEqual(value, marks[type])) delete common[type];
				}
			}
			if (!Object.keys(common).length) return undefined;
		}
	}
	return common;
}

function resolveUserMarks(
	editor: Editor,
	attributes: Record<string, unknown> | undefined,
): Record<string, unknown> {
	const marks: Record<string, unknown> = {};
	for (const [type, value] of Object.entries(attributes ?? {})) {
		const schema = editor.schema.resolveInline(type);
		if (schema?.kind !== "mark" || schema.system || value == null) continue;
		marks[type] = value;
	}
	return marks;
}

export function shouldReplaceEmptyMarkdownTarget(
	block: BlockHandle | null,
): boolean {
	return (
		block?.type === "paragraph" &&
		shouldTrimLeadingBlankBlockGenerationText(block)
	);
}

export function shouldTrimLeadingBlankBlockGenerationText(
	block: BlockHandle | null,
): boolean {
	return (
		!!block &&
		block
			.inlineDeltas()
			.every(
				(delta) =>
					isDeleted(delta) ||
					(typeof delta.insert === "string" && !delta.insert.trim()),
			)
	);
}

export function trimLeadingBlankBlockGenerationText(text: string): string {
	return text.replace(/^(?:[ \t]*\r?\n)+/, "");
}

export function resolveBlockInsertionOffset(
	editor: Editor,
	blockId: string,
): number {
	const selection = editor.selection;
	if (selection?.type === "text") {
		const slices = getTextSelectionSlices(editor, selection);
		const last = slices[slices.length - 1];
		if (last?.block.id === blockId) return last.to;
		const first = slices[0];
		if (first?.block.id === blockId) return first.from;
	}
	const block = editor.getBlock(blockId);
	if (!block) return 0;
	const length = block.length();
	const text = block.textContent();
	return length === text.length && !text.trim() ? 0 : length;
}
