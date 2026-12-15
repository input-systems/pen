import { createRemoteUpdateOrigin } from "@input/pen-yjs";
import {
	applyYjsAwarenessUpdate,
	encodeYjsAwarenessUpdate,
} from "@input/pen-yjs/awareness";
import { describe, expect, it, vi } from "vitest";

import { createNativeSurface } from "../nativeSurface";
import { insertDivider, open } from "./surface.testHelpers";

describe("native flush", () => {
	it("C2: never applies queued input or completes a save against a replacement document", async () => {
		const phone = await open();
		phone.edit(0, 0, "first");
		phone.render();
		const replacement = await phone.peer();
		replacement.edit(0, 5, "replacement");
		const pending = phone.surface.flush(2);
		phone.editor.loadDocument(replacement.editor.documentScope.doc);
		await phone.editor.whenReady();

		phone.select(0, 5);
		phone.surface.toggleFormat("bold");
		phone.edit(0, 5, "stale");
		phone.render();
		await expect(pending).rejects.toThrow(/document/i);
		await expect(phone.surface.flush(phone.native().ack)).rejects.toThrow(
			/document/i,
		);

		const fresh = createNativeSurface(phone.editor);
		expect(fresh.getSnapshot().native.text).toBe("replacement");
		expect(fresh.getSnapshot().native.runs[0]?.bold).toBe(false);
	});

	it("N2: rejects both pending and immediate flushes until the corrected frame is visible", async () => {
		const { editor, edit, native, surface, render } = await open();
		edit(0, 0, "PRIVATE\nDRAFT");
		insertDivider(editor, "divider");
		const { revision, ack, text } = native();
		const pending = surface.flush(ack + 1);
		let finish!: (seq: number) => void;
		const inFlight = surface.flush(
			new Promise<number>((resolve) => {
				finish = resolve;
			}),
		);
		edit(0, text.length, "NEW");
		expect(native()).toMatchObject({ ack: ack + 1, text });
		await expect(pending).rejects.toThrow(/rejected/);
		await expect(surface.flush(ack + 1)).rejects.toThrow(/rejected/);
		surface.rendered(revision);
		await expect(surface.flush(ack + 1)).rejects.toThrow(/rejected/);
		render();
		finish(ack + 1);
		await expect(inFlight).rejects.toThrow(/rejected/);
		await surface.flush(ack + 1);
		edit(0, 7, "NEW");
		render();
		await surface.flush(native().ack);
		expect(native().text).toBe("NEW\nDRAFT");
	});

	it("C2: rechecks editing permission for queued input, history, formatting and flush", async () => {
		let allowed = true;
		const { edit, select, history, surface, native, render } = await open(
			undefined,
			() => allowed,
		);
		edit(0, 0, "Friday");
		select(0, 6);
		allowed = false;
		surface.toggleFormat("bold");
		edit(0, 6, "Tuesday");
		history("undo");
		expect(native().text).toBe("Friday");
		expect(native().runs[0]?.bold).toBe(false);
		await expect(surface.flush(native().ack)).rejects.toThrow();
		allowed = true;
		render();
		edit(6, 6, "!");
		expect(native().text).toBe("Friday!");
	});

	it("C3: a final flush waits for the view and propagates native failures", async () => {
		const { edit, surface, native, render } = await open();
		const { revision } = native();
		edit(0, 0, "last edit");
		let finished = false;
		const flush = surface.flush(Promise.resolve(native().ack)).then(() => {
			finished = true;
		});
		surface.rendered(revision);
		await Promise.resolve();
		expect(finished).toBe(false);
		render();
		await flush;
		expect(finished).toBe(true);
		await expect(
			surface.flush(Promise.reject(new Error("invalid frame"))),
		).rejects.toThrow("invalid frame");
	});

	it("C3: waits for the last native event when flushing marked text", async () => {
		const { surface, edit, native, render } = await open();
		const { revision } = native();
		const unsubscribe = surface.subscribe(() => undefined);
		const flush = surface.flush(1);
		expect(native().revision).toBe(revision);
		unsubscribe();
		edit(0, 0, "入力");
		render();
		await flush;
		expect(native().text).toBe("入力");
	});

	it("C3: detaching while the native flush call is pending rejects the flush", async () => {
		const { editor } = await open();
		const surface = createNativeSurface(editor);
		const unsubscribe = surface.subscribe(() => undefined);
		const flush = surface.flush(new Promise<number>(() => undefined));
		unsubscribe();
		await expect(flush).rejects.toThrow(/detached/);
	});

	it("C3: the flush deadline includes the native call and ignores a late sequence", async () => {
		const { surface, native, render } = await open();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			let finish!: (seq: number) => void;
			const flush = surface.flush(
				new Promise<number>((resolve) => {
					finish = resolve;
				}),
			);
			const rejected = expect(flush).rejects.toThrow(/Timed out/);
			vi.advanceTimersByTime(2000);
			await rejected;
			render();
			finish(native().ack);
			await Promise.resolve();
		} finally {
			vi.useRealTimers();
		}
		await expect(surface.flush(native().ack)).resolves.toBe(false);
	});

	it("C3: a flush reports whether its frame reveals another writer's change", async () => {
		const phone = await open();
		phone.edit(0, 0, "Send Friday");
		phone.render();
		const { revision, ack } = phone.native();
		const web = await phone.peer();
		web.edit(0, 0, "Do NOT ");
		phone.merge(web.doc);
		// the keyboard commits marked text typed against the frame without the peer's prefix
		const flush = phone.surface.flush(ack + 1);
		phone.edit(11, 11, "!", revision);
		phone.render();
		await expect(flush).resolves.toBe(true);
		expect(phone.native().text).toBe("Do NOT Send Friday!");
		// local input, a selection and a collaborator's cursor are not another writer's change
		const { length } = phone.native().text;
		phone.edit(length, length, "?");
		phone.select(0, 2);
		web.select(1, 1);
		const awareness = web.editor.internals.awareness;
		const own = phone.editor.internals.awareness;
		if (!awareness || !own) throw new Error("Missing awareness");
		applyYjsAwarenessUpdate(
			own,
			encodeYjsAwarenessUpdate(awareness, [web.editor.clientId]),
			createRemoteUpdateOrigin(),
		);
		expect(phone.native().cursors).toHaveLength(1);
		const local = phone.surface.flush(phone.native().ack);
		phone.render();
		await expect(local).resolves.toBe(false);
		// a later remote change does not hide one the awaited frame revealed
		let finish!: (seq: number) => void;
		const racing = phone.surface.flush(
			new Promise<number>((resolve) => {
				finish = resolve;
			}),
		);
		web.edit(0, 0, "x");
		phone.merge(web.doc);
		finish(phone.native().ack);
		await Promise.resolve();
		web.edit(0, 0, "y");
		phone.merge(web.doc);
		phone.render();
		await expect(racing).resolves.toBe(true);
		web.edit(0, 0, "z");
		phone.merge(web.doc);
		phone.render();
		await expect(phone.surface.flush(phone.native().ack)).resolves.toBe(
			false,
		);
	});

	it.each([
		{ drawn: "acknowledgment", unseen: false },
		{ drawn: "first remote edit", unseen: true },
		{ drawn: "latest remote edit", unseen: true },
	] as const)(
		"C3: a flush reports edits through the drawn $drawn",
		async ({ drawn, unseen }) => {
			const phone = await open();
			phone.edit(0, 0, "Friday");
			phone.render();
			const web = await phone.peer();
			phone.edit(6, 6, "!");
			const local = phone.native();
			const pending = phone.surface.flush(local.ack);
			// let flush observe the acknowledgment before the view draws it
			await Promise.resolve();
			web.edit(0, 0, "On ");
			phone.merge(web.doc);
			const first = phone.native();
			web.edit(0, 0, "Due ");
			phone.merge(web.doc);

			const frames = {
				acknowledgment: local,
				"first remote edit": first,
				"latest remote edit": phone.native(),
			};
			phone.surface.rendered(frames[drawn].revision);
			await expect(pending).resolves.toBe(unseen);
		},
	);

	it("C3: detaching a surface cancels a flush and ignores late native edits", async () => {
		const { editor, edit, native } = await open();
		edit(0, 0, "Original");
		const surface = createNativeSurface(editor);
		const unsubscribe = surface.subscribe(() => undefined);
		const flush = surface.flush(1);
		unsubscribe();
		surface.receive({
			seq: 1,
			revision: 1,
			text: "Late",
			start: 0,
			end: 8,
			selectionStart: 4,
			selectionEnd: 4,
		});
		await expect(flush).rejects.toThrow(/detached/);
		expect(native().text).toBe("Original");
	});
});
