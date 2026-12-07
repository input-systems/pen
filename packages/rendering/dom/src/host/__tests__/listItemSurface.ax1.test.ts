// @vitest-environment jsdom

import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { afterEach, describe, expect, it } from "vitest";
import { DATA_ATTRS } from "../../utils/dataAttributes";
import { mountEditor } from "../mountEditor";

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	document.body.replaceChildren();
});

function mount() {
	const editor = createEditor({
		schema: defaultSchema,
		preset: { resolve: () => ({ extensions: [] }) },
	});
	const root = document.createElement("div");
	document.body.append(root);
	const mounted = mountEditor(editor, root);
	cleanups.push(() => {
		mounted.destroy();
		void editor.destroy();
	});
	const blockHost = (blockId: string) =>
		root.querySelector<HTMLElement>(`[${DATA_ATTRS.blockId}="${blockId}"]`)!;
	const inlineHost = (blockId: string) =>
		blockHost(blockId).matches(`[${DATA_ATTRS.inlineContent}]`)
			? blockHost(blockId)
			: blockHost(blockId).querySelector<HTMLElement>(`[${DATA_ATTRS.inlineContent}]`)!;
	return { editor, mounted, blockHost, inlineHost };
}

describe("AX1: a vanilla list item's editable surface never takes the list-item role", () => {
	it("AX1: a list item mounts with a separate inline host under its role=listitem block host", () => {
		const { editor, blockHost, inlineHost } = mount();
		const item = crypto.randomUUID();
		editor.apply(
			[{ type: "insert-block", blockId: item, blockType: "bulletListItem", props: {}, position: "last" }],
			{ origin: "user" },
		);

		expect(blockHost(item).getAttribute("role")).toBe("listitem");
		expect(inlineHost(item)).not.toBe(blockHost(item));
		expect(inlineHost(item).hasAttribute("role")).toBe(false);
	});

	it("AX1: a one-element paragraph that becomes a list item is rebuilt with a separate inline host, its text kept", () => {
		const { editor, blockHost, inlineHost } = mount();
		const id = editor.firstBlock()!.id;
		editor.apply([{ type: "splice-text", blockId: id, from: 0, to: 0, insert: "alpha" }], {
			origin: "user",
		});
		expect(inlineHost(id)).toBe(blockHost(id));

		editor.apply([{ type: "set-props", blockId: id, props: { type: "bulletListItem" } }], {
			origin: "user",
		});

		expect(blockHost(id).getAttribute("role")).toBe("listitem");
		expect(inlineHost(id)).not.toBe(blockHost(id));
		expect(inlineHost(id).hasAttribute("role")).toBe(false);
		expect(inlineHost(id).textContent).toBe("alpha");
		expect(document.querySelectorAll(`[${DATA_ATTRS.blockId}="${id}"]`)).toHaveLength(1);
	});
});
