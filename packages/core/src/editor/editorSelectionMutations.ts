import type {
	ApplyOptions,
	Block,
	DocumentOp,
	Editor,
	Position,
} from "@input/pen-types";
import { blocksToOps } from "../importerUtils";
import { applyTextReplacement } from "../commands/rangeReplace";
import {
	resolveCellSelectionCoord,
	resolveCellSelectionMatrix,
} from "./cellSelection";

function firstSelectedPosition(
	editor: Editor,
	ids: readonly string[],
): Position | null {
	const state = editor.documentState;
	let first = ids[0]!;
	let index = state.preorderIndexOf(first);
	for (const id of ids) {
		const at = state.preorderIndexOf(id);
		if (at < 0) return null;
		if (at < index) {
			first = id;
			index = at;
		}
	}
	const rootIndex = state.indexOf(first);
	if (rootIndex >= 0) {
		const previous = state.blockOrder[rootIndex - 1];
		return previous ? { after: previous } : "first";
	}
	const parent = state.parentOf(first);
	if (!parent) return null;
	const childIndex = state.childrenOf(parent).indexOf(first);
	return childIndex < 0 ? null : { parent, index: childIndex };
}

export function replaceEditorSelection(
	editor: Editor,
	content: string | Block[],
	options?: ApplyOptions,
): void {
	const sel = editor.selection;
	if (!sel) return;

	if (sel.type === "text") {
		if (typeof content !== "string") {
			editor.internals.emit("diagnostic", {
				code: "selection-unsupported-content",
				level: "warn",
				source: "core",
				message: "A text selection cannot be replaced with blocks.",
				remediation: "Pass a string or select the blocks to replace.",
			});
			return;
		}
		applyTextReplacement(editor, sel, content, options);
		return;
	}

	if (sel.type === "block" && sel.blockIds.length > 0) {
		const position = firstSelectedPosition(editor, sel.blockIds);
		if (!position) return;
		const blocks =
			typeof content === "string"
				? [{ type: "paragraph", props: {}, content }]
				: content;
		const ops: DocumentOp[] = sel.blockIds.map((blockId) => ({
			type: "delete-block",
			blockId,
		}));
		ops.push(...blocksToOps(blocks, { position }));
		editor.apply(ops, options);
	}
}

export function deleteEditorSelection(
	editor: Editor,
	options?: ApplyOptions,
): void {
	const sel = editor.selection;
	if (!sel) return;

	if (sel.type === "text") {
		applyTextReplacement(editor, sel, "", options);
		return;
	}

	if (sel.type === "block") {
		const ops: DocumentOp[] = sel.blockIds.map((id: string) => ({
			type: "delete-block" as const,
			blockId: id,
		}));
		editor.apply(ops, options);
		editor.setSelection(null);
	}

	if (sel.type === "cell") {
		const block = editor.getBlock(sel.blockId);
		if (!block) return;
		const table = block.as("table");
		if (!table) return;
		// An in-cell range (A1) deletes that range, not the cell's text.
		if (sel.text) {
			const coord = resolveCellSelectionCoord(block, sel, sel.anchor);
			if (!coord) return;
			const from = Math.min(sel.text.anchor, sel.text.focus);
			const to = Math.max(sel.text.anchor, sel.text.focus);
			if (to > from) {
				editor.apply(
					[
						{
							type: "splice-text",
							blockId: sel.blockId,
							cell: { row: coord.row, col: coord.col },
							from,
							to,
							insert: "",
						},
					],
					options,
				);
			}
			editor.setSelection({
				...sel,
				text: { anchor: from, focus: from },
			});
			return;
		}
		const ops: DocumentOp[] = [];
		for (const rowCells of resolveCellSelectionMatrix(block, sel)) {
			for (const cellCoord of rowCells) {
				const cell = table.tableCell(cellCoord.row, cellCoord.col);
				if (!cell) continue;
				const len = cell.length();
				if (len > 0) {
					ops.push({
						type: "splice-text",
						blockId: sel.blockId,
						cell: { row: cellCoord.row, col: cellCoord.col },
						from: 0,
						to: len,
						insert: "",
					});
				}
			}
		}
		if (ops.length > 0) {
			editor.apply(ops, options);
		}
		editor.setSelection({
			...sel,
			head: sel.anchor,
		});
	}
}
