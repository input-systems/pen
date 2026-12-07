import { describe, expect, it } from "vitest";
import { createHeadlessEditor } from "../editor/editor";
import { createDefaultSchema } from "./fixtures/testSchema";

describe("change summary splice lists (SCALE4)", () => {
	it("SCALE4: blocks inserted with text of one length share one frozen splice list", () => {
		const editor = createHeadlessEditor({ schema: createDefaultSchema() });
		const texts = ["abc", "xyz", "hello"];
		editor.apply(
			texts.flatMap((text, index) => [
				{ type: "insert-block" as const, blockId: `b${index}`, blockType: "paragraph", props: {}, position: "last" as const },
				{ type: "splice-text" as const, blockId: `b${index}`, from: 0, to: 0, insert: text },
			]),
			{ origin: "user" },
		);

		const byBlock = new Map(
			(editor.lastChangeSummary?.blockText ?? []).map((change) => [change.blockId, change.splices]),
		);
		expect(byBlock.get("b0")).toEqual([{ from: 0, to: 0, insertLength: 3 }]);
		expect(byBlock.get("b0")).toBe(byBlock.get("b1"));
		expect(byBlock.get("b2")).toEqual([{ from: 0, to: 0, insertLength: 5 }]);
		expect(byBlock.get("b2")).not.toBe(byBlock.get("b0"));
		expect(Object.isFrozen(byBlock.get("b0"))).toBe(true);
		editor.destroy();
	});
});
