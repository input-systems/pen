// @vitest-environment jsdom

import React, { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import {
	assetProviderFacet,
	clipboardFacet,
	createEditor as createCoreEditor,
	defineExtension,
} from "@input/pen-core";
import { htmlImporter } from "@input/pen-interop/html";
import { defaultPreset } from "@input/pen";
import { EditorRoot, type EditorRootProps } from "../primitives/editor/root";
import { defaultSchema } from "@input/pen-schema";

(
	globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("HTML paste default lives on the preset, not react", () => {
	it("R8 scopes host assets and importers to their current props", async () => {
		const assets = { upload: vi.fn(), resolve: vi.fn(), delete: vi.fn() };
		const hostAssets = { ...assets };
		const nestedAssets = { ...assets };
		const editor = createCoreEditor({
			schema: defaultSchema,
			extensions: [
				defineExtension({
					name: "paste",
					facets: [
						clipboardFacet.of({ html: htmlImporter }),
						assetProviderFacet.of(assets),
					],
				}),
			],
		});
		const original = editor.facet(clipboardFacet);
		const root = createRoot(document.createElement("div"));
		const render = (props: Pick<EditorRootProps, "assets" | "importers">) =>
			act(async () => {
				root.render(
					React.createElement(EditorRoot, { editor, ...props }),
				);
			});

		await render({});
		expect(editor.facet(assetProviderFacet)).toBe(assets);
		expect(editor.facet(clipboardFacet)).toBe(original);

		const importers = { assets: nestedAssets };
		await render({ importers, assets: hostAssets });
		expect(editor.facet(assetProviderFacet)).toBe(hostAssets);
		expect(editor.facet(clipboardFacet)).toEqual({
			html: htmlImporter,
			...importers,
		});
		await render({ importers });
		expect(editor.facet(assetProviderFacet)).toBe(nestedAssets);
		await render({});
		expect(editor.facet(assetProviderFacet)).toBe(assets);
		expect(editor.facet(clipboardFacet)).toBe(original);

		await render({ importers });
		await act(async () => root.unmount());
		expect(editor.facet(assetProviderFacet)).toBe(assets);
		expect(editor.facet(clipboardFacet)).toBe(original);
		await editor.destroy();
	});

	it("defaultPreset() + EditorRoot without importers keeps the HTML importer", async () => {
		const editor = createCoreEditor({
			preset: defaultPreset({
				tools: false,
				deltaStream: false,
				undo: false,
				shortcuts: false,
			}),
		});
		const container = document.createElement("div");
		document.body.appendChild(container);
		const root = createRoot(container);

		await act(async () => {
			root.render(React.createElement(EditorRoot, { editor }));
		});

		expect(editor.facet(clipboardFacet)).toMatchObject({
			html: htmlImporter,
		});

		await act(async () => {
			root.unmount();
		});
		container.remove();
		await editor.destroy();
	});

	it("a host markdown-only importers prop keeps the preset HTML importer", async () => {
		const editor = createCoreEditor({
			preset: defaultPreset({
				tools: false,
				deltaStream: false,
				undo: false,
				shortcuts: false,
			}),
		});
		const markdown = {
			name: "markdown",
			mimeType: "text/markdown",
			parse: () => [],
			import: () => undefined,
		};
		const container = document.createElement("div");
		document.body.appendChild(container);
		const root = createRoot(container);

		await act(async () => {
			root.render(
				React.createElement(EditorRoot, {
					editor,
					importers: { markdown },
				}),
			);
		});

		expect(editor.facet(clipboardFacet)).toMatchObject({
			html: htmlImporter,
			markdown,
		});

		await act(async () => {
			root.unmount();
		});
		expect(editor.facet(clipboardFacet)).toMatchObject({
			html: htmlImporter,
		});
		container.remove();
		await editor.destroy();
	});

	it("bare createEditor + EditorRoot does not install an HTML importer", async () => {
		const editor = createCoreEditor({ schema: defaultSchema });
		const container = document.createElement("div");
		document.body.appendChild(container);
		const root = createRoot(container);

		await act(async () => {
			root.render(React.createElement(EditorRoot, { editor }));
		});

		const value = editor.facet(clipboardFacet);
		expect(
			value == null ||
				Array.isArray(value) ||
				Object.keys(value).length === 0,
		).toBe(true);

		await act(async () => {
			root.unmount();
		});
		container.remove();
		await editor.destroy();
	});
});
