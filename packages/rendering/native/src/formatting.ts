import {
	convertBlockOps,
	marksAtOffset,
	usesInlineTextSelection,
} from "@input/pen-core";
import type { Editor } from "@input/pen-types";

import type { NativeRange, Projection } from "./projection";

type MarkFormat = "bold" | "italic" | "underline" | "strikethrough" | "code";
type BlockFormat =
	| "bulletListItem"
	| "numberedListItem"
	| "blockquote"
	| "paragraph"
	| "codeBlock"
	| "heading1"
	| "heading2"
	| "heading3";

/** Inline marks and block formats supported by the native view. */
export type PenFormat = MarkFormat | BlockFormat;

/** Active formats, link and selection state for a host toolbar. */
export type PenFormatState = Record<PenFormat, boolean> & {
	link: string | null;
	hasSelection: boolean;
	inlineLabel: string | null;
	textColor: string | null;
	backgroundColor: string | null;
	textAlignment: string | null;
};

/** Marks toggled at a caret for the next typed text, like pen-dom's pending marks. */
export type TypingMarks = Record<string, true | { color: string } | null>;

export const isBlockFormat = (format: string): format is BlockFormat =>
	format === "bulletListItem" ||
	format === "numberedListItem" ||
	format === "blockquote" ||
	format === "paragraph" ||
	format === "codeBlock" ||
	format === "heading1" ||
	format === "heading2" ||
	format === "heading3";

export function getLinkRange(projection: Projection, range: NativeRange) {
	return projection.links.find(
		(link) => link.start <= range.start && range.end <= link.end,
	);
}

export function getFormatState(
	editor: Editor,
	projection: Projection,
	range: NativeRange,
	typing: TypingMarks,
): PenFormatState {
	const { start, end } = range;
	const hasSelection = start !== end;
	const selected = projection.runs.filter(
		(run) =>
			run.block !== "image" &&
			run.start < run.end &&
			start < run.end &&
			end > run.start,
	);
	const active = projection.runs.find((run) => start <= run.end);
	const blocks = hasSelection ? selectedTextBlocks(editor) : [];
	const first = blocks[0]?.type ?? active?.block;
	const blockType = blocks.every((block) => block.type === first)
		? first
		: undefined;
	const hasMark = (mark: MarkFormat) => {
		if (hasSelection)
			return selected.length > 0 && selected.every((run) => run[mark]);
		return mark in typing ? typing[mark] === true : Boolean(active?.[mark]);
	};
	const color = (mark: "textColor" | "backgroundColor") => {
		if (hasSelection)
			return selected.every((run) => run[mark] === selected[0]?.[mark])
				? (selected[0]?.[mark] ?? null)
				: null;
		const pending = typing[mark];
		return pending === undefined
			? (active?.[mark] ?? null)
			: pending && pending !== true
				? pending.color
				: null;
	};
	const heading = (level: number) =>
		blockType === "heading" &&
		(hasSelection
			? blocks.every((block) => block.props.level === level)
			: active?.level === level);
	return {
		hasSelection,
		inlineLabel:
			selected.length === 1 &&
			selected[0]?.start === start &&
			selected[0].end === end
				? (selected[0].atom?.label ?? null)
				: null,
		textAlignment: active?.textAlignment ?? null,
		textColor: color("textColor"),
		backgroundColor: color("backgroundColor"),
		code: hasMark("code"),
		paragraph: blockType === "paragraph",
		heading1: heading(1),
		heading2: heading(2),
		heading3: heading(3),
		codeBlock: blockType === "codeBlock",
		bold: hasMark("bold"),
		italic: hasMark("italic"),
		underline: hasMark("underline"),
		strikethrough: hasMark("strikethrough"),
		link: getLinkRange(projection, range)?.href ?? null,
		bulletListItem: blockType === "bulletListItem",
		numberedListItem: blockType === "numberedListItem",
		blockquote: blockType === "blockquote",
	};
}

// explicit marks replace the command's defaults, so start from the marks at the caret
export function getInsertMarks(editor: Editor, typing: TypingMarks) {
	const selection = editor.selection;
	if (selection?.type !== "text") return;
	const block = editor.getBlock(selection.focus.blockId);
	return {
		...(block &&
			marksAtOffset(block, selection.focus.offset, editor.schema)),
		...typing,
	};
}

export function selectedTextBlocks(editor: Editor) {
	return editor
		.getSelectedBlocks()
		.filter((block) =>
			usesInlineTextSelection(editor.schema.resolve(block.type)),
		);
}

/** Turn the selected blocks into the format, or back into paragraphs when it is active. */
export function toggleBlockFormat(
	editor: Editor,
	format: BlockFormat,
	active: boolean,
) {
	const level =
		!active && format.startsWith("heading")
			? Number(format.slice(-1))
			: undefined;
	const newType = active ? "paragraph" : level ? "heading" : format;
	if (!editor.schema.resolve(newType)) return;
	const ops = selectedTextBlocks(editor).flatMap((block) =>
		convertBlockOps(editor, {
			blockId: block.id,
			newType,
			newProps: level ? { level } : undefined,
		}),
	);
	if (ops.length) editor.apply(ops, { origin: "user" });
}
