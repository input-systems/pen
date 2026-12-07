import type { DocumentOp } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import { createEditor } from "./ops.testHelpers";

describe("the retained last change summary (SCALE4)", () => {
	it("shares one empty formatRanges across an import's text changes and keeps their splices", () => {
		const editor = createEditor();
		const ops: DocumentOp[] = [];
		for (let index = 0; index < 20; index += 1) {
			ops.push(
				{ type: "insert-block", blockId: `b${index}`, blockType: "paragraph", props: {}, position: "last" },
				{ type: "splice-text", blockId: `b${index}`, from: 0, to: 0, insert: `block ${index}` },
				{ type: "format-text", blockId: `b${index}`, from: 0, to: 5, marks: { bold: true } },
			);
		}
		editor.apply(ops, { origin: "import" });
		const blockText = editor.lastChangeSummary!.blockText;
		expect(blockText).toHaveLength(20);
		for (const change of blockText) {
			expect(change.splices).toEqual([
				{ from: 0, to: 0, insertLength: `block ${change.blockId.slice(1)}`.length },
			]);
			expect(change.formatRanges).toEqual([]);
			expect(change.formatRanges).toBe(blockText[0]!.formatRanges);
			expect(Object.isFrozen(change.formatRanges)).toBe(true);
		}

		// A format change on stored text still reports its range.
		editor.apply([{ type: "format-text", blockId: "b3", from: 0, to: 5, marks: { italic: true } }]);
		expect(editor.lastChangeSummary!.blockText).toEqual([
			{ blockId: "b3", splices: [], formatRanges: [{ from: 0, to: 5 }] },
		]);
		editor.destroy();
	});

	it("does not keep the commit's stored-block reads after the commit is dispatched", () => {
		const editor = createEditor();
		editor.apply([
			{ type: "insert-block", blockId: "a", blockType: "paragraph", props: {}, position: "last" },
			{ type: "splice-text", blockId: "a", from: 0, to: 0, insert: "a" },
		]);
		expect((editor as unknown as { _storedBlocks: unknown })._storedBlocks).toBeNull();
		editor.destroy();
	});
});
