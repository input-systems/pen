import { createRemoteUpdateOrigin } from "@input/pen-yjs";
import {
	applyYjsAwarenessUpdate,
	encodeYjsAwarenessUpdate,
} from "@input/pen-yjs/awareness";
import type { DocumentOp } from "@input/pen-types";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { insertDivider, open } from "./surface.testHelpers";

const prepend = (blockId: string, text: string): DocumentOp[] => [
	{
		type: "insert-block",
		blockId,
		blockType: "paragraph",
		props: {},
		position: "first",
	},
	{ type: "splice-text", blockId, from: 0, to: 0, insert: text },
];

describe("native collaboration", () => {
	it("A5: keeps a native selection on its word after a Yjs update", async () => {
		const phone = await open();
		phone.edit(0, 0, "Ship Friday.");
		phone.select(5, 11);
		const web = await phone.peer();
		web.edit(0, 0, "We ");
		phone.merge(web.doc);
		expect(phone.native()).toMatchObject({
			text: "We Ship Friday.",
			start: 8,
			end: 14,
		});
		phone.surface.toggleFormat("underline");
		web.merge(phone.doc);
		expect(web.native().runs[1]).toMatchObject({
			start: 8,
			end: 14,
			underline: true,
		});
		phone.history("undo");
		expect(phone.native().text).toBe("We Ship Friday.");
		expect(phone.native().runs[0]?.underline).toBe(false);
		phone.history("redo");
		expect(phone.native().runs[1]?.underline).toBe(true);
	});

	it("COL1: renders a peer’s relative caret without writing it into the document", async () => {
		const phone = await open();
		phone.edit(0, 0, "Hi\nFriday");
		const web = await phone.peer();
		web.select(5, 5);
		const remote = web.editor.internals.awareness;
		const local = phone.editor.internals.awareness;
		if (!remote || !local) throw new Error("Missing awareness");
		applyYjsAwarenessUpdate(
			local,
			encodeYjsAwarenessUpdate(remote, [web.editor.clientId]),
			createRemoteUpdateOrigin(),
		);
		expect(phone.native().cursors).toMatchObject([{ start: 5, end: 5 }]);
		expect(phone.native().text).toBe("Hi\nFriday");
	});

	it("COL1: concurrent edits converge and undo affects only the local writer", async () => {
		const phone = await open();
		phone.edit(0, 0, "Hi");
		phone.editor.undoManager.stopCapturing();
		const web = await phone.peer();
		phone.edit(2, 2, " 🌊");
		web.edit(0, 0, "Hello! ");
		phone.merge(web.doc);
		web.merge(phone.doc);
		expect(phone.native()).toMatchObject({
			text: "Hello! Hi 🌊",
			start: 12,
			end: 12,
			canUndo: true,
		});
		expect(web.native().text).toBe(phone.native().text);
		const remote = createRemoteUpdateOrigin();
		phone.doc.on("update", (update: Uint8Array) => {
			Y.applyUpdate(web.doc, update, remote);
		});
		web.doc.on("update", (update: Uint8Array) => {
			Y.applyUpdate(phone.doc, update, remote);
		});
		phone.history("undo");
		expect(phone.native()).toMatchObject({
			text: "Hello! Hi",
			canRedo: true,
		});
		expect(web.native().text).toBe("Hello! Hi");
		phone.history("redo");
		expect(web.native().text).toBe("Hello! Hi 🌊");
		web.history("undo");
		expect(phone.native().text).toBe("Hi 🌊");
	});

	it("C2: rebases native keystrokes that raced an undelivered remote change", async () => {
		const phone = await open();
		phone.edit(0, 0, "Friday");
		const { revision } = phone.native();
		const web = await phone.peer();
		web.edit(0, 0, "Ship ");
		phone.merge(web.doc);
		phone.edit(6, 6, "!", revision);
		phone.edit(7, 7, "!", revision);
		expect(phone.native()).toMatchObject({
			text: "Ship Friday!!",
			start: 13,
			end: 13,
		});
		phone.render();
		phone.edit(13, 13, ".");
		web.merge(phone.doc);
		expect(web.native().text).toBe("Ship Friday!!.");
	});

	it("C2: keeps a peer's insertion inside a native autocorrection", async () => {
		const phone = await open();
		phone.edit(0, 0, "teh");
		const { revision } = phone.native();
		const web = await phone.peer();
		web.edit(1, 1, "X");
		web.select(1, 2);
		web.surface.toggleFormat("bold");
		phone.merge(web.doc);
		phone.edit(0, 3, "the", revision);
		expect(phone.native().text).toBe("theX");
		expect(phone.native().runs.at(-1)).toMatchObject({
			start: 3,
			end: 4,
			bold: true,
		});
		web.merge(phone.doc);
		expect(web.native().text).toBe("theX");
	});

	it("C2: tracks stale typing across separate changes at both sides of a range", async () => {
		const phone = await open();
		phone.edit(0, 0, "abc");
		const { revision } = phone.native();
		const web = await phone.peer();
		web.edit(0, 0, "1");
		phone.merge(web.doc);
		web.edit(4, 4, "2");
		phone.merge(web.doc);
		phone.edit(0, 3, "new", revision);
		phone.edit(3, 3, "!", revision);
		expect(phone.native()).toMatchObject({
			text: "1new!2",
			start: 5,
			end: 5,
		});
	});

	it("C2: maps selection and typing sent before an undo is rendered", async () => {
		const { history, native, select, edit } = await open();
		edit(0, 0, "world");
		select(0, 0);
		edit(0, 0, "Hello ");
		const { revision } = native();
		history("undo");
		select(6, 11, revision);
		expect(native()).toMatchObject({ text: "world", start: 0, end: 5 });
		edit(6, 11, "there", revision);
		expect(native()).toMatchObject({
			text: "there",
			start: 5,
			end: 5,
			ack: 6,
		});
	});

	it.each(["XX", ""])(
		"C2: maps %j and a following keystroke into a surviving paragraph changed in a structural commit",
		async (text) => {
			const phone = await open();
			phone.edit(0, 0, "hello");
			const { revision } = phone.native();
			const web = await phone.peer();
			const first = web.editor.firstBlock();
			if (!first) throw new Error("Missing first block");
			web.editor.apply([
				...prepend("prefix", "Prefix"),
				{
					type: "splice-text",
					blockId: first.id,
					from: 5,
					to: 5,
					insert: "!",
				},
			]);
			phone.merge(web.doc);
			phone.edit(1, 3, text, revision);
			expect(phone.native().text).toBe("Prefix\nh" + text + "lo!");
			const caret = 1 + text.length;
			phone.edit(caret, caret, "?", revision);
			expect(phone.native()).toMatchObject({
				text: "Prefix\nh" + text + "?lo!",
				start: 7 + caret + 1,
				end: 7 + caret + 1,
			});
			web.merge(phone.doc);
			expect(web.native().text).toBe(phone.native().text);
		},
	);

	it("C2: keeps the paragraph boundary and separate edits inside the surviving paragraph", async () => {
		const phone = await open();
		phone.edit(0, 0, "hello");
		const { revision } = phone.native();
		const web = await phone.peer();
		const first = web.editor.firstBlock();
		if (!first) throw new Error("Missing first block");
		web.editor.apply([
			...prepend("prefix", "Prefix"),
			{
				type: "splice-text",
				blockId: first.id,
				from: 5,
				to: 5,
				insert: "!",
			},
			{
				type: "splice-text",
				blockId: first.id,
				from: 0,
				to: 0,
				insert: "Say ",
			},
		]);
		phone.merge(web.doc);
		phone.edit(0, 3, "Yel", revision);
		phone.edit(3, 3, "l", revision);
		expect(phone.native()).toMatchObject({
			text: "Prefix\nSay Yelllo!",
			start: 15,
			end: 15,
		});
	});

	it("C2: keeps stale typing in its original paragraph when a peer prepends an identical one", async () => {
		const phone = await open();
		phone.edit(0, 0, "Hi");
		const { revision } = phone.native();
		const web = await phone.peer();
		web.editor.apply(prepend("copy", "Hi"));
		phone.merge(web.doc);
		phone.edit(1, 1, "!", revision);
		expect(phone.native()).toMatchObject({
			text: "Hi\nH!i",
			start: 5,
			end: 5,
		});
	});

	it("C2: keeps the edit in its paragraph when a single remote update surrounds it", async () => {
		const phone = await open();
		phone.edit(0, 0, "Hi");
		const { revision } = phone.native();
		const web = await phone.peer();
		web.editor.apply([
			...prepend("before", "First"),
			{
				type: "insert-block",
				blockId: "after",
				blockType: "paragraph",
				props: {},
				position: "last",
			},
			{
				type: "splice-text",
				blockId: "after",
				from: 0,
				to: 0,
				insert: "Last",
			},
		]);
		phone.merge(web.doc);
		phone.edit(1, 1, "!", revision);
		expect(phone.native()).toMatchObject({
			text: "First\nH!i\nLast",
			start: 8,
			end: 8,
		});
	});

	it.each([
		["a split", "ABCDEF", [3, 3, "\n"], [5, 6], "ABC\nDE!?"],
		["a join", "ABC\nDEF", [3, 4, ""], [5, 6], "ABCD!?F"],
	] as const)(
		"C2: maps a stale edit and the next keystroke through %s by another writer",
		async (_, initial, [from, to, text], [start, end], expected) => {
			const phone = await open();
			phone.edit(0, 0, initial);
			phone.render();
			const { revision } = phone.native();
			const web = await phone.peer();
			web.edit(from, to, text);
			phone.merge(web.doc);
			phone.edit(start, end, "!", revision);
			phone.edit(end, end, "?", revision);
			expect(phone.native().text).toBe(expected);
			phone.render();
			await phone.surface.flush(phone.native().ack);
			web.merge(phone.doc);
			expect(web.native().text).toBe(expected);
		},
	);

	it("C2: keeps a stale edit and the next keystroke in a paragraph another writer moved", async () => {
		const phone = await open();
		phone.edit(0, 0, "hello\nworld");
		phone.render();
		const { revision } = phone.native();
		const web = await phone.peer();
		const first = web.editor.firstBlock();
		if (!first) throw new Error("Missing first block");
		web.editor.apply([
			{ type: "move-block", blockId: first.id, position: "last" },
		]);
		phone.merge(web.doc);
		phone.edit(1, 3, "", revision);
		phone.edit(1, 1, "X", revision);
		expect(phone.native()).toMatchObject({
			text: "world\nhXlo",
			start: 8,
			end: 8,
		});
		phone.render();
		await phone.surface.flush(phone.native().ack);
	});

	it("C2: follows a moved paragraph even when both paragraphs read the same", async () => {
		const phone = await open();
		phone.edit(0, 0, "hello\nhello");
		phone.select(0, 5);
		phone.surface.toggleFormat("bold");
		phone.render();
		const { revision } = phone.native();
		const web = await phone.peer();
		const first = web.editor.firstBlock();
		if (!first) throw new Error("Missing first block");
		web.editor.apply([
			{ type: "move-block", blockId: first.id, position: "last" },
		]);
		phone.merge(web.doc);
		phone.edit(1, 3, "X", revision);
		phone.edit(2, 2, "!", revision);
		expect(phone.native()).toMatchObject({
			text: "hello\nhX!lo",
			start: 9,
			end: 9,
		});
		expect(phone.editor.getBlock(first.id)?.textContent()).toBe("hX!lo");
		web.merge(phone.doc);
		expect(web.native().text).toBe(phone.native().text);
	});

	it.each([
		[3, "ABC", "\nDEFx"],
		[6, "ABC\nDEFx", ""],
	] as const)(
		"C2: keeps typing together at offset %i on an edge of text a peer split and changed",
		async (offset, before, after) => {
			const phone = await open();
			phone.edit(0, 0, "ABCDEF");
			const { revision } = phone.native();
			const web = await phone.peer();
			web.edit(3, 3, "\n");
			web.edit(7, 7, "x");
			phone.merge(web.doc);
			phone.edit(offset, offset, "!", revision);
			expect(phone.native()).toMatchObject({
				text: before + "!" + after,
				start: before.length + 1,
				end: before.length + 1,
			});
			phone.edit(offset + 1, offset + 1, "?", revision);
			expect(phone.native()).toMatchObject({
				text: before + "!?" + after,
				start: before.length + 2,
				end: before.length + 2,
			});
			web.merge(phone.doc);
			expect(web.native().text).toBe(phone.native().text);
		},
	);

	it("C2: refuses continued typing inside an ambiguous split until the view displays the correction", async () => {
		const phone = await open();
		phone.edit(0, 0, "ABCDEF");
		phone.render();
		const { revision, ack } = phone.native();
		const web = await phone.peer();
		web.edit(3, 3, "\n");
		web.edit(7, 7, "x");
		phone.merge(web.doc);

		phone.edit(4, 4, "!", revision);
		phone.edit(5, 5, "?", revision);
		expect(phone.native()).toMatchObject({
			text: "ABC\nDEFx",
			ack: ack + 2,
		});
		await expect(phone.surface.flush(ack + 2)).rejects.toThrow(/rejected/);
		phone.render();
		phone.edit(5, 5, "?");
		phone.render();
		await phone.surface.flush(ack + 3);
		expect(phone.native().text).toBe("ABC\nD?EFx");
	});

	it("C2: refuses a stale edit in text another writer moved to an unknown place", async () => {
		const phone = await open();
		phone.edit(0, 0, "ABCDEF");
		phone.render();
		const { revision, ack } = phone.native();
		const web = await phone.peer();
		web.edit(3, 3, "\n");
		web.edit(7, 7, "x");
		phone.merge(web.doc);
		const pending = phone.surface.flush(ack + 1);
		phone.edit(5, 6, "!", revision);
		expect(phone.native().text).toBe("ABC\nDEFx");
		await expect(pending).rejects.toThrow(/rejected/);
	});

	it("N2, C2: refuses an entire stale replacement crossing a hidden block", async () => {
		const phone = await open();
		phone.edit(0, 0, "Start\nEnd");
		const { revision } = phone.native();
		const web = await phone.peer();
		insertDivider(web.editor, "rule");
		web.edit(7, 7, "x");
		phone.merge(web.doc);
		phone.edit(0, 9, "Replacement", revision);
		expect(phone.native().text).toBe("Start\nExnd");
		expect(phone.editor.getBlock("rule")?.type).toBe("divider");
	});
});
