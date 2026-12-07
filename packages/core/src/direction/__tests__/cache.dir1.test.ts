import { describe, expect, it } from "vitest";

import { createHeadlessEditor } from "../../index";
import { defaultSchema } from "../../__tests__/fixtures/testSchema";
import { createDirectionCache, MAX_DIRECTION_ENTRIES } from "../cache";
import { resolveBlockDirection } from "../resolve";

describe("direction cache DIR1", () => {
	it("DIR1: get misses after a revision or facet key change, invalidate, or clear", () => {
		const cache = createDirectionCache();
		cache.set("b1", 1, "ltr", "ltr:0");
		expect(cache.get("b1", 1, "ltr:0")).toBe("ltr");
		expect(cache.get("b1", 2, "ltr:0")).toBeUndefined();

		cache.set("b1", 2, "rtl", "ltr:0");
		expect(cache.get("b1", 2, "rtl:0")).toBeUndefined();

		cache.set("b1", 2, "rtl", "ltr:0");
		cache.invalidate("b1");
		expect(cache.get("b1", 2, "ltr:0")).toBeUndefined();

		cache.set("b2", 1, "ltr", "ltr:0");
		cache.clear();
		expect(cache.get("b2", 1, "ltr:0")).toBeUndefined();
	});

	it("DIR1: a committed text edit re-resolves the block (the revision moved)", () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		const blockId = editor.firstBlock()!.id;
		editor.apply([{ type: "splice-text", blockId, from: 0, to: 0, insert: "Hello" }]);
		expect(resolveBlockDirection(editor, editor.getBlock(blockId)!)).toBe("ltr");
		editor.apply([{ type: "splice-text", blockId, from: 0, to: 5, insert: "مرحبا" }]);
		expect(resolveBlockDirection(editor, editor.getBlock(blockId)!)).toBe("rtl");
		editor.destroy();
	});

	it("DIR1: a loaded document re-resolves a block id it reuses at an unchanged revision", async () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		await editor.whenReady();
		const blockId = editor.firstBlock()!.id;
		editor.apply([{ type: "splice-text", blockId, from: 0, to: 0, insert: "مرحبا" }]);
		const { adapter } = editor.internals;
		const snapshot = adapter.createSnapshot(editor.internals.crdtDoc);
		editor.apply([{ type: "splice-text", blockId, from: 0, to: 5, insert: "Hello" }]);
		expect(resolveBlockDirection(editor, editor.getBlock(blockId)!)).toBe("ltr");
		const revision = editor.getBlockRevision(blockId);

		// A snapshot restore binds another document without a commit: the
		// block keeps its id and revision, its text is the snapshot's.
		editor.loadDocument(adapter.restoreSnapshot(editor.internals.crdtDoc, snapshot));
		await editor.whenReady();
		expect(editor.getBlockRevision(blockId)).toBe(revision);
		expect(resolveBlockDirection(editor, editor.getBlock(blockId)!)).toBe("rtl");
		await editor.destroy();
	});
});

describe("DIR1 cache bound (SCALE4)", () => {
	it("SCALE4: keeps at most MAX_DIRECTION_ENTRIES blocks and evicts the least recently used", () => {
		const cache = createDirectionCache();
		for (let index = 0; index < MAX_DIRECTION_ENTRIES; index += 1) {
			cache.set(`b${index}`, 1, "ltr");
		}
		// Reading b0 makes it the most recent, so the next set evicts b1.
		expect(cache.get("b0", 1)).toBe("ltr");
		cache.set("extra", 1, "rtl");

		expect(cache.get("b1", 1)).toBeUndefined();
		expect(cache.get("b0", 1)).toBe("ltr");
		expect(cache.get("extra", 1)).toBe("rtl");
		expect(cache.get(`b${MAX_DIRECTION_ENTRIES - 1}`, 1)).toBe("ltr");
	});
});
