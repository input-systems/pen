// @vitest-environment jsdom

import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FieldEditorSession } from "../../field-editor/controller";
import {
	bindEditorDocumentKeyDown,
	type CellSelectionKeyDownHandler,
} from "../documentShortcuts";
import { handleTableCellSelectionKeyDown } from "../tableCellNavigation";

/**
 * API9: the grid keyboard rides with the surface that renders table cells.
 * `bindEditorDocumentKeyDown` routes a cell selection's keys only through
 * the `cellSelectionKeyDown` its caller passes, so `mountEditor()` (no table
 * renderer) does not bundle it, while React and Vue pass the shipped one.
 */

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	document.body.replaceChildren();
});

async function setup(
	cellSelectionKeyDown?: CellSelectionKeyDownHandler,
) {
	const editor = createEditor({
		schema: defaultSchema,
		preset: { resolve: () => ({ extensions: [] }) },
	});
	await editor.whenReady();
	editor.apply([
		{
			type: "insert-block",
			blockId: "t1",
			blockType: "table",
			props: {},
			position: "last",
		},
	]);
	editor.setSelection({
		type: "cell",
		blockId: "t1",
		anchor: { row: 0, col: 0 },
		head: { row: 0, col: 0 },
	});
	const root = document.createElement("div");
	const focusTarget = document.createElement("div");
	focusTarget.tabIndex = 0;
	root.append(focusTarget);
	document.body.append(root);
	focusTarget.focus();
	const fieldEditor = {
		isComposing: false,
		isEditing: false,
		focusBlockId: null,
	} as unknown as FieldEditorSession;
	const unbind = bindEditorDocumentKeyDown({
		editor,
		fieldEditor,
		root,
		cellSelectionKeyDown,
	});
	cleanups.push(() => {
		unbind();
		editor.destroy();
	});
	const press = (key: string) => {
		const event = new KeyboardEvent("keydown", {
			key,
			bubbles: true,
			cancelable: true,
		});
		focusTarget.dispatchEvent(event);
		return event;
	};
	return { editor, press };
}

describe("API9: table-cell keyboard is passed by the surface that renders cells", () => {
	it("API9: a cell selection's keys reach the cellSelectionKeyDown the binding was given", async () => {
		const handler = vi.fn<CellSelectionKeyDownHandler>(() => true);
		const { press } = await setup(handler);

		const event = press("ArrowRight");

		expect(handler).toHaveBeenCalledTimes(1);
		expect(handler.mock.calls[0]?.[0]).toMatchObject({ event });
		expect(event.defaultPrevented).toBe(true);
	});

	it("API9: without cellSelectionKeyDown the document keys leave the cell selection alone", async () => {
		const { editor, press } = await setup();

		const event = press("ArrowRight");

		expect(event.defaultPrevented).toBe(false);
		expect(editor.selection).toMatchObject({
			type: "cell",
			head: { row: 0, col: 0 },
		});
	});

	it("API9: with the shipped handleTableCellSelectionKeyDown, ArrowRight moves the cell selection (FE6)", async () => {
		const { editor, press } = await setup(handleTableCellSelectionKeyDown);

		const event = press("ArrowRight");

		expect(event.defaultPrevented).toBe(true);
		expect(editor.selection).toMatchObject({
			type: "cell",
			head: { row: 0, col: 1 },
		});
	});
});
