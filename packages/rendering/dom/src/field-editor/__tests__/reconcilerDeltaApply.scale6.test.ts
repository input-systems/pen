// @vitest-environment jsdom

import { defaultSchema } from "@input/pen-schema";
import { afterEach, describe, expect, it } from "vitest";
import { DATA_ATTRS } from "../../utils/dataAttributes";
import { getLogicalNodeLength } from "../inlineAtomDom";
import { applyDeltaToDOM } from "../reconcilerDeltaApply";
import { fullReconcileDeltasToDOM } from "../reconcilerFull";
import { extractTextFromDOM } from "../textDiff";

const hosts: HTMLElement[] = [];

afterEach(() => {
	for (const host of hosts) {
		host.remove();
	}
	hosts.length = 0;
});

function mountInline(
	deltas: Parameters<typeof fullReconcileDeltasToDOM>[0],
): HTMLElement {
	const host = document.createElement("span");
	host.setAttribute(DATA_ATTRS.inlineContent, "");
	document.body.append(host);
	hosts.push(host);
	fullReconcileDeltasToDOM(deltas, host, defaultSchema, {
		urlPolicy: { resolve: () => null },
	});
	return host;
}

function childShape(host: HTMLElement): string[] {
	return Array.from(host.childNodes, (node) =>
		node.nodeType === Node.TEXT_NODE
			? `#text:${(node as Text).data}`
			: `<${node.nodeName.toLowerCase()}>:${node.textContent}`,
	);
}

describe("SCALE6 incremental reconcile keeps the field's text nodes", () => {
	it("typing at the end of a field extends its last text node instead of adding one per character", () => {
		const host = mountInline([{ insert: "Hello" }]);
		const text = host.firstChild;

		for (const [index, character] of [..." world"].entries()) {
			expect(
				applyDeltaToDOM(
					[{ retain: 5 + index }, { insert: character }],
					host,
					defaultSchema,
				),
			).toBe(true);
		}

		expect(extractTextFromDOM(host)).toBe("Hello world");
		expect(host.childNodes).toHaveLength(1);
		expect(host.firstChild).toBe(text);
	});

	it("typing after a mark at the end of a field adds one plain text node and then extends it", () => {
		const host = mountInline([
			{ insert: "Hi " },
			{ insert: "bold", attributes: { bold: true } },
		]);

		applyDeltaToDOM([{ retain: 7 }, { insert: "x" }], host, defaultSchema);
		applyDeltaToDOM([{ retain: 8 }, { insert: "y" }], host, defaultSchema);

		expect(childShape(host)).toEqual([
			"#text:Hi ",
			"<strong>:bold",
			"#text:xy",
		]);
		expect(getLogicalNodeLength(host)).toBe(9);
	});

	it("unmarked text at the boundary before a mark goes into the plain text before it", () => {
		const host = mountInline([
			{ insert: "Hi " },
			{ insert: "bold", attributes: { bold: true } },
		]);

		applyDeltaToDOM([{ retain: 3 }, { insert: "x" }], host, defaultSchema);

		expect(childShape(host)).toEqual(["#text:Hi x", "<strong>:bold"]);
	});

	it("an insert or delete inside a text node edits it in place and keeps a range after the edit", () => {
		const host = mountInline([{ insert: "Hello world" }]);
		const text = host.firstChild as Text;
		const range = document.createRange();
		range.setStart(text, 11);
		range.collapse(true);

		applyDeltaToDOM([{ retain: 5 }, { insert: "," }], host, defaultSchema);
		expect(host.firstChild).toBe(text);
		expect(text.data).toBe("Hello, world");
		// `insertData` moves a boundary after the insert; the old full-text
		// replace reset it to the start of the node.
		expect(range.startContainer).toBe(text);
		expect(range.startOffset).toBe(12);

		applyDeltaToDOM([{ retain: 5 }, { delete: 1 }], host, defaultSchema);
		expect(host.firstChild).toBe(text);
		expect(text.data).toBe("Hello world");
		expect(range.startOffset).toBe(11);
	});

	it("a delete that ends a marked run's text inside it keeps the rest of the run", () => {
		const host = mountInline([
			{ insert: "Hi " },
			{ insert: "bold", attributes: { bold: true } },
		]);

		applyDeltaToDOM([{ retain: 5 }, { delete: 2 }], host, defaultSchema);

		expect(childShape(host)).toEqual(["#text:Hi ", "<strong>:bo"]);
	});
});
