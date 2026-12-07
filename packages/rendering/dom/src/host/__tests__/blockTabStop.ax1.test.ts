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

function mountTwoParagraphs() {
	const editor = createEditor({
		schema: defaultSchema,
		preset: { resolve: () => ({ extensions: [] }) },
	});
	const first = editor.firstBlock()!.id;
	const second = crypto.randomUUID();
	editor.apply(
		[
			{ type: "splice-text", blockId: first, from: 0, to: 0, insert: "alpha" },
			{
				type: "insert-block",
				blockId: second,
				blockType: "paragraph",
				props: {},
				position: { after: first },
			},
		],
		{ origin: "user" },
	);
	const root = document.createElement("div");
	document.body.append(root);
	const mounted = mountEditor(editor, root);
	cleanups.push(() => {
		mounted.destroy();
		void editor.destroy();
	});
	const blockHost = (blockId: string) =>
		root.querySelector<HTMLElement>(`[${DATA_ATTRS.blockId}="${blockId}"]`)!;
	return { mounted, first, second, blockHost };
}

describe("AX1: a one-element text block keeps its block tab stop", () => {
	it("AX1: releasing a block's field leaves the block host at tabindex -1, like a block never edited", () => {
		const { mounted, first, second, blockHost } = mountTwoParagraphs();
		expect(blockHost(first).getAttribute("tabindex")).toBe("-1");
		expect(blockHost(second)).not.toBeNull();

		mounted.fieldEditor.activate(first);
		mounted.fieldEditor.activate(second);

		expect(blockHost(first).getAttribute("tabindex")).toBe("-1");
		expect(blockHost(first).hasAttribute("contenteditable")).toBe(false);
	});
});
