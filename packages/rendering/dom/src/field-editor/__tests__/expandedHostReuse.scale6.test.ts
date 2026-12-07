// @vitest-environment jsdom

import type { Editor } from "@input/pen-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DATA_ATTRS } from "../../utils/dataAttributes";
import { ExpandedContentEditableBackend } from "../expandedContentEditableBackend";
import { FieldEditorImpl } from "../fieldEditorImpl";
import {
	removeEditContext,
	seedParagraphs,
} from "./fieldEditorFixtures.testHelpers";

const fixtures: Array<{
	editor: Editor;
	fieldEditor: FieldEditorImpl;
	root: HTMLElement;
}> = [];

afterEach(() => {
	vi.restoreAllMocks();
	for (const fixture of fixtures.splice(0)) {
		fixture.fieldEditor.destroy();
		fixture.root.remove();
		fixture.editor.destroy();
	}
});

function appendBlock(host: HTMLElement, blockId: string, text: string): void {
	const block = document.createElement("div");
	block.setAttribute(DATA_ATTRS.editorBlock, "");
	block.setAttribute(DATA_ATTRS.blockId, blockId);
	const inline = document.createElement("div");
	inline.setAttribute(DATA_ATTRS.inlineContent, "");
	inline.textContent = text;
	block.appendChild(inline);
	host.appendChild(block);
}

/** Three paragraphs under a blocks host, on the contenteditable backend. */
function mount() {
	removeEditContext();
	const texts = ["alpha", "bravo", "charlie"];
	const { editor, blockIds } = seedParagraphs(texts);
	const fieldEditor = new FieldEditorImpl(editor);
	const root = document.createElement("div");
	root.setAttribute(DATA_ATTRS.editorRoot, "");
	const host = document.createElement("div");
	host.setAttribute(DATA_ATTRS.editorBlocksHost, "");
	root.appendChild(host);
	for (const [index, blockId] of blockIds.entries()) {
		appendBlock(host, blockId, texts[index]!);
	}
	document.body.appendChild(root);
	fieldEditor.setRootElement(root);
	fieldEditor.activate(blockIds[0]!);
	fixtures.push({ editor, fieldEditor, root });
	return { editor, fieldEditor, blockIds };
}

function backendOf(fieldEditor: FieldEditorImpl) {
	return fieldEditor["_backendLifecycle"].current;
}

/**
 * Counts the expanded backend's attach and release. jsdom does not reflect
 * `contentEditable` to the attribute, so the backend lifecycle is the
 * observable: each release and re-attach removed and re-set `contenteditable`
 * on the blocks host and focused it, which in a browser recalculated the style
 * of every element in the document.
 */
function watchExpandedBackend() {
	const activate = vi.spyOn(
		ExpandedContentEditableBackend.prototype,
		"activate",
	);
	const deactivate = vi.spyOn(
		ExpandedContentEditableBackend.prototype,
		"deactivate",
	);
	return () => ({
		activate: activate.mock.calls.length,
		deactivate: deactivate.mock.calls.length,
	});
}

describe("SCALE6: a cross-block range keeps its expanded host", () => {
	it("SCALE6: growing the range into another block does not release and re-set the blocks host", () => {
		const { editor, fieldEditor, blockIds } = mount();
		const [first, second, third] = blockIds;
		editor.setSelection(
			{
				type: "text",
				anchor: { blockId: first!, offset: 2 },
				focus: { blockId: second!, offset: 3 },
			},
			{ origin: "keyboard" },
		);
		expect(fieldEditor.getSnapshot().mode).toBe("expanded");
		const backend = backendOf(fieldEditor);
		expect(backend).toBeInstanceOf(ExpandedContentEditableBackend);
		const counts = watchExpandedBackend();

		editor.setSelection(
			{
				type: "text",
				anchor: { blockId: first!, offset: 2 },
				focus: { blockId: third!, offset: 4 },
			},
			{ origin: "keyboard" },
		);

		expect(counts()).toEqual({ activate: 0, deactivate: 0 });
		expect(backendOf(fieldEditor)).toBe(backend);
		expect(fieldEditor.getSnapshot().mode).toBe("expanded");
		expect(fieldEditor.getSnapshot().activeBlockIds).toEqual([
			first,
			second,
			third,
		]);
	});

	it("SCALE6: shrinking the range keeps the host, collapsing it releases the host", () => {
		const { editor, fieldEditor, blockIds } = mount();
		const [first, second, third] = blockIds;
		editor.setSelection(
			{
				type: "text",
				anchor: { blockId: first!, offset: 2 },
				focus: { blockId: third!, offset: 4 },
			},
			{ origin: "keyboard" },
		);
		const backend = backendOf(fieldEditor);
		const counts = watchExpandedBackend();

		editor.setSelection(
			{
				type: "text",
				anchor: { blockId: first!, offset: 2 },
				focus: { blockId: second!, offset: 1 },
			},
			{ origin: "keyboard" },
		);
		expect(counts()).toEqual({ activate: 0, deactivate: 0 });
		expect(backendOf(fieldEditor)).toBe(backend);
		expect(fieldEditor.getSnapshot().mode).toBe("expanded");

		editor.selectText(first!, 1, 1, { origin: "keyboard" });
		expect(fieldEditor.getSnapshot().mode).toBe("single");
		expect(counts().deactivate).toBe(1);
		expect(backendOf(fieldEditor)).not.toBeInstanceOf(
			ExpandedContentEditableBackend,
		);
	});
});
