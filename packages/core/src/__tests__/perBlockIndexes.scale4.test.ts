import type { DocumentOp } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import { createDirectionCache } from "../direction/cache";
import { PositionedList } from "../editor/positionedList";
import { createEditor } from "./ops.testHelpers";

/** Reads a private field of a core object in a test. */
function internal<T>(owner: unknown, key: string): T {
	return (owner as Record<string, T>)[key]!;
}

function importOps(count: number): DocumentOp[] {
	const ops: DocumentOp[] = [];
	for (let index = 0; index < count; index += 1) {
		ops.push(
			{ type: "insert-block", blockId: `b${index}`, blockType: "paragraph", props: {}, position: "last" },
			{ type: "splice-text", blockId: `b${index}`, from: 0, to: 0, insert: `block ${index}` },
		);
	}
	return ops;
}

describe("per-block indexes hold no entry a block does not need (SCALE4)", () => {
	it("SCALE4: a flat import keeps no children entry per leaf block in the change-summary index", () => {
		const editor = createEditor();
		editor.apply(importOps(50), { origin: "import" });
		const snapshot = internal<{ snapshot(): { childrenByParentId: Map<string | null, readonly string[]> } }>(
			editor,
			"_blockIndex",
		).snapshot();
		expect([...snapshot.childrenByParentId.keys()]).toEqual([null]);
		expect(snapshot.childrenByParentId.get(null)).toHaveLength(editor.documentState.blockOrder.length);
		editor.destroy();
	});

	it("SCALE4: the top-level list is the root order while no root is parent-claimed, and splits from it on a claim", () => {
		const editor = createEditor();
		editor.apply(importOps(5), { origin: "import" });
		const state = editor.documentState;
		const roots = state.rootBlockIds();
		const before = [...roots];
		expect(roots).toBe(state.blockOrder);
		expect(state.rootBlockIndexOf("b3")).toBe(state.indexOf("b3"));

		editor.apply([{ type: "move-block", blockId: "b4", position: { after: "b0" } }]);
		expect(state.rootBlockIds()).toBe(state.blockOrder);
		expect(state.rootBlockIndexOf("b4")).toBe(state.indexOf("b4"));
		// A held list never changes.
		expect([...roots]).toEqual(before);
		expect(roots).not.toBe(state.rootBlockIds());
		editor.destroy();
	});

	it("SCALE4: a tail append to an exact list keeps no per-id replay mark, and positions stay exact", () => {
		const list = PositionedList.of([])!;
		const ids = Array.from({ length: 1000 }, (_, k) => `b${k}`);
		expect(list.splice(0, 0, ids)).toEqual([]);
		expect(internal<Map<string, number>>(list, "_placedAfter").size).toBe(0);
		expect(internal<unknown[]>(list, "_edits")).toHaveLength(0);
		for (const id of ["b0", "b500", "b999"]) expect(list.indexOf(id)).toBe(ids.indexOf(id));

		// A splice in the middle logs an edit; the tail append after it still
		// leaves every position right.
		list.splice(10, 1, ["m"]);
		list.splice(list.length, 0, ["t1", "t2"]);
		const naive = [...ids];
		naive.splice(10, 1, "m");
		naive.push("t1", "t2");
		expect([...list.ids]).toEqual(naive);
		for (const id of naive) expect(list.indexOf(id)).toBe(naive.indexOf(id));
		expect(list.indexOf("b10")).toBe(-1);

		// Replacing the tail of an exact list is exact again.
		const exact = PositionedList.of(["a", "b", "c"])!;
		expect(exact.splice(1, 2, ["d", "e", "f"])).toEqual(["b", "c"]);
		expect(internal<Map<string, number>>(exact, "_placedAfter").size).toBe(0);
		expect(["a", "d", "e", "f"].map((id) => exact.indexOf(id))).toEqual([0, 1, 2, 3]);
		expect(exact.indexOf("b")).toBe(-1);
	});

	it("DIR1, SCALE4: the direction cache holds one number per block and clears on a facet key change", () => {
		const cache = createDirectionCache();
		cache.set("a", 3, "rtl", "k1");
		cache.set("b", 4, "ltr", "k1");
		expect(cache.get("a", 3, "k1")).toBe("rtl");
		expect(cache.get("b", 4, "k1")).toBe("ltr");
		expect(cache.get("a", 2, "k1")).toBeUndefined();

		// Entries resolved under another facet key are gone once one is set
		// under the new key.
		cache.set("a", 5, "ltr", "k2");
		expect(cache.get("b", 4, "k1")).toBeUndefined();
		expect(cache.get("b", 4, "k2")).toBeUndefined();
		expect(cache.get("a", 5, "k2")).toBe("ltr");

		// A revision the number encoding cannot hold exactly is not cached.
		cache.set("c", 2 ** 53, "rtl", "k2");
		expect(cache.get("c", 2 ** 53, "k2")).toBeUndefined();
		cache.set("c", 0, "rtl", "k2");
		expect(cache.get("c", 0, "k2")).toBe("rtl");
	});
});
