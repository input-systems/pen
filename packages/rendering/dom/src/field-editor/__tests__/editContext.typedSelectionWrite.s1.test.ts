// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { domSelectionToEditor } from "../selectionReader";
import {
	cleanupMountedFields,
	mountField,
	type FakeEditContext,
} from "./fieldEditorFixtures.testHelpers";

afterEach(() => {
	vi.restoreAllMocks();
	cleanupMountedFields();
});

/** Chromium updates the buffer and its selection, then fires `textupdate`. */
function typeInto(editContext: FakeEditContext, offset: number, text: string): void {
	editContext.text = `${editContext.text.slice(0, offset)}${text}${editContext.text.slice(offset)}`;
	editContext.selectionStart = offset + text.length;
	editContext.selectionEnd = offset + text.length;
	editContext.textUpdate(offset, offset, text);
}

const SELECTION_WRITERS = [
	"setBaseAndExtent",
	"addRange",
	"removeAllRanges",
	"collapse",
	"extend",
] as const;

describe("S1 / W3.R6 a typed textupdate writes the native range once", () => {
	it("each typed character moves the DOM caret with one selection write, and the DOM, buffer and record agree", () => {
		const { editor, fieldEditor, root, inline, blockId, editContext, text } =
			mountField("hello", { editContext: true });
		fieldEditor.activateTextSelection(blockId, 5, 5);
		const selection = document.getSelection()!;
		const writes = SELECTION_WRITERS.map((name) => vi.spyOn(selection, name));
		const writeCount = () =>
			writes.reduce((total, spy) => total + spy.mock.calls.length, 0);

		for (const [index, character] of [..." world"].entries()) {
			const before = writeCount();
			typeInto(editContext, 5 + index, character);
			expect(writeCount() - before).toBe(1);
			const caret = 6 + index;
			expect(editor.selection).toMatchObject({
				type: "text",
				anchor: { blockId, offset: caret },
				focus: { blockId, offset: caret },
			});
			expect(domSelectionToEditor(root, selection)).toEqual({
				anchor: { blockId, offset: caret },
				focus: { blockId, offset: caret },
			});
			expect(editContext.selectionStart).toBe(caret);
			expect(editContext.selectionEnd).toBe(caret);
		}

		expect(text()).toBe("hello world");
		// SCALE6: the typed run extends the field's one text node.
		expect(inline.childNodes).toHaveLength(1);
	});
});
