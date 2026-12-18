import { describe, expect, it, vi } from "vitest";
import {
	assetProviderFacet,
	clipboardFacet,
	createEditor,
	defineExtension,
} from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { bindEditorPaste, getPasteImporters } from "../field-editor/clipboard";

const html = { name: "html", mimeType: "text/html", import: () => undefined };
const markdown = { ...html, name: "markdown", mimeType: "text/markdown" };

describe("R8 host paste bindings", () => {
	it("R3 R4 keeps computed keys live while mounted and on release", async () => {
		const updatedHtml = { ...html, name: "updated" };
		const hostMarkdown = { ...markdown, name: "host" };
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [
				defineExtension({
					name: "computed-importers",
					facets: [
						clipboardFacet.compute(["document"], (current) => ({
							html: current.firstBlock()?.length()
								? updatedHtml
								: html,
							markdown,
						})),
					],
				}),
			],
		});
		const release = bindEditorPaste(editor, {
			importers: { markdown: hostMarkdown },
		});
		const mounted = getPasteImporters(editor);
		expect(mounted).toEqual({ html, markdown: hostMarkdown });
		expect(getPasteImporters(editor)).toBe(mounted);

		editor.apply(
			[
				{
					type: "splice-text",
					blockId: editor.firstBlock()!.id,
					from: 0,
					to: 0,
					insert: "x",
				},
			],
			{ origin: "user" },
		);
		expect(getPasteImporters(editor)).toEqual({
			html: updatedHtml,
			markdown: hostMarkdown,
		});
		release();
		expect(getPasteImporters(editor)).toEqual({
			html: updatedHtml,
			markdown,
		});
		await editor.destroy();
	});

	it("preserves assigned tables and removes only the releasing host", async () => {
		const editor = createEditor({ schema: defaultSchema });
		const assigned = [{ html }, { markdown }];
		editor.internals.assignSlot("paste:importers", assigned);
		const hostHtml = { ...html, name: "host" };
		const hostMarkdown = { ...markdown, name: "host" };
		const releaseHtml = bindEditorPaste(editor, {
			importers: { html: hostHtml },
		});
		const releaseMarkdown = bindEditorPaste(editor, {
			importers: { html: undefined, markdown: hostMarkdown },
		});
		expect(getPasteImporters(editor)).toEqual({
			html: hostHtml,
			markdown: hostMarkdown,
		});
		releaseHtml();
		expect(getPasteImporters(editor)).toEqual({
			html,
			markdown: hostMarkdown,
		});
		releaseMarkdown();
		expect(editor.facet(clipboardFacet)).toBe(assigned);
		await editor.destroy();
	});

	it("respects asset slot writes made before and during a binding", async () => {
		const editor = createEditor({ schema: defaultSchema });
		const assigned = { upload: vi.fn(), resolve: vi.fn(), delete: vi.fn() };
		const assets = { ...assigned };
		editor.internals.assignSlot("paste:assetProvider", assigned);
		const release = bindEditorPaste(editor, { assets });
		expect(editor.facet(assetProviderFacet)).toBe(assets);
		release();
		expect(editor.facet(assetProviderFacet)).toBe(assigned);

		const releaseAgain = bindEditorPaste(editor, { assets });
		editor.internals.assignSlot("paste:assetProvider", undefined);
		expect(editor.facet(assetProviderFacet)).toBe(assets);
		releaseAgain();
		expect(editor.facet(assetProviderFacet)).toBeUndefined();
		await editor.destroy();
	});
});
