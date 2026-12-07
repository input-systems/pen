// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { DATA_ATTRS } from "../../utils/dataAttributes";
import { listDomBlockChunks } from "../blockChunks";

function element(attribute?: string): HTMLElement {
	const node = document.createElement("div");
	if (attribute) node.setAttribute(attribute, "");
	return node;
}

describe("listDomBlockChunks", () => {
	it("SCALE6: lists the root's own chunk wrappers", () => {
		const root = element(DATA_ATTRS.editorRoot);
		const host = element(DATA_ATTRS.editorBlocksHost);
		const chunks = [element(DATA_ATTRS.blockChunk), element(DATA_ATTRS.blockChunk)];
		host.append(...chunks);
		root.append(host);

		expect(listDomBlockChunks(root)).toEqual(chunks);
	});

	it("SCALE6: a root without chunks of its own ignores a nested editor's chunks", () => {
		const root = element(DATA_ATTRS.editorRoot);
		const block = element();
		const nested = element(DATA_ATTRS.editorRoot);
		const nestedHost = element(DATA_ATTRS.editorBlocksHost);
		nestedHost.append(element(DATA_ATTRS.blockChunk));
		nested.append(nestedHost);
		block.append(nested);
		root.append(block);

		expect(listDomBlockChunks(root)).toBeNull();
		expect(listDomBlockChunks(nested)).toHaveLength(1);
	});
});
