import { describe, expect, it } from "vitest";

import { open } from "./surface.testHelpers";

describe("native history", () => {
	it("Native history: continuous typing stays one undo step", async () => {
		const { edit, history, native } = await open();
		edit(0, 0, "H");
		edit(1, 1, "i");
		history("undo");
		expect(native().text).toBe("");
	});

	it("Native history: a caret move starts a fresh undo group", async () => {
		const { edit, select, history, native } = await open();
		edit(0, 0, "World");
		select(0, 0);
		edit(0, 0, "Hello ");
		history("undo");
		expect(native()).toMatchObject({ text: "World", start: 0, end: 0 });
	});

	it("Native history: publishes one acknowledgment after undo and ignores a repeated request", async () => {
		const { edit, select, surface, native, history, render } = await open();
		edit(0, 0, "Hi");
		select(0, 0);
		edit(0, 0, "Say ");
		const { revision, ack } = native();
		const seq = ack + 1;
		const frames: ReturnType<typeof native>[] = [];
		const unsubscribe = surface.subscribe(() => frames.push(native()));
		const flush = surface.flush(seq);
		history("undo");
		surface.receive({ history: "undo", seq, revision });
		render();
		await flush;
		unsubscribe();
		expect(frames).toMatchObject([
			{ ack: seq, text: "Hi", start: 0, end: 0, canRedo: true },
		]);
	});

	it("Native history: flushing an empty undo stack still receives an acknowledgment", async () => {
		const { history, native, surface, render, format } = await open();
		surface.toggleFormat("bold");
		const flush = surface.flush(1);
		history("undo");
		render();
		await flush;
		expect(native()).toMatchObject({ ack: 1, text: "", canRedo: false });
		expect(format().bold).toBe(false);
	});

	it("Native history: clears unapplied typing marks across undo and redo", async () => {
		const { edit, history, surface, format } = await open();
		edit(0, 0, "a");
		surface.toggleFormat("bold");
		history("undo");
		expect(format().bold).toBe(false);
		surface.toggleFormat("italic");
		history("redo");
		expect(format().italic).toBe(false);
	});
});
