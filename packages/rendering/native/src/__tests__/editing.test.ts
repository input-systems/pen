import { describe, expect, it } from "vitest";

import { insertDivider, open } from "./surface.testHelpers";

describe("native editing", () => {
	it("N1: replaces a UTF-16 range and ignores repeated events", async () => {
		const { native, edit, editor, surface } = await open();
		edit(0, 0, "A🎵B");
		edit(1, 3, "Y");
		surface.receive({
			start: 0,
			end: 1,
			text: "Z",
			selectionStart: 1,
			selectionEnd: 1,
			seq: 1,
			revision: 0,
		});
		expect(editor.firstBlock()?.textContent()).toBe("AYB");
		expect(native()).toMatchObject({ start: 2, end: 2, ack: 2 });
	});

	it("LOC4: avoids splitting a surrogate pair in a malformed edit", async () => {
		const { native, edit } = await open();
		edit(0, 0, "a🌊b");
		edit(2, 3, "");
		expect(native().text).toBe("a🌊b");
	});

	it("D6: splits, formats and merges through Pen's commands", async () => {
		const { native, edit, editor, surface, select } = await open();
		edit(0, 0, "Hi\nFriday");
		expect(editor.blockCount()).toBe(2);
		select(3, 9);
		surface.toggleFormat("bold");
		expect(editor.lastBlock()?.textDeltas()).toEqual([
			{ insert: "Friday", attributes: { bold: true } },
		]);
		expect(native().runs.at(-1)).toMatchObject({
			start: 3,
			end: 9,
			bold: true,
		});
		edit(2, 3, "");
		expect(editor.blockCount()).toBe(1);
		expect(native()).toMatchObject({ text: "HiFriday", start: 2 });
		expect(native().runs.at(-1)).toMatchObject({
			start: 2,
			end: 8,
			bold: true,
		});
	});

	it("I6: runs list Enter behavior in Pen, including exiting the empty item", async () => {
		const { native, edit, surface, editor, render } = await open();
		edit(0, 0, "Buy");
		surface.toggleFormat("bulletListItem");
		expect(editor.firstBlock()?.type).toBe("bulletListItem");
		edit(3, 3, "\n");
		expect(editor.lastBlock()?.type).toBe("bulletListItem");
		edit(4, 4, "\n");
		expect(editor.lastBlock()?.type).toBe("paragraph");
		expect(native().text).toBe("Buy\n");
		render();
		await surface.flush(native().ack);
	});

	it("I6: pastes multiline text into an empty list item as one change that keeps blank lines", async () => {
		const { native, edit, surface, editor, history, render } = await open();
		surface.toggleFormat("bulletListItem");
		render();
		const flush = surface.flush(native().ack + 1);
		let commits = 0;
		editor.on("commit", () => commits++);
		edit(0, 0, "first\n\nsecond");
		expect(commits).toBe(1);
		expect(native()).toMatchObject({
			text: "first\n\nsecond",
			start: 13,
			end: 13,
		});
		expect([...editor.blocks()].map((block) => block.type)).toEqual([
			"bulletListItem",
			"bulletListItem",
			"bulletListItem",
		]);
		render();
		await flush;
		history("undo");
		expect(native().text).toBe("");
		expect(editor.firstBlock()?.type).toBe("bulletListItem");
	});

	it.each(["\r\n", "\r"])(
		"N1: keeps the caret and following keystroke after a paste with %j separators",
		async (separator) => {
			const { edit, native, render, surface } = await open();
			const { revision } = native();
			const text = "one" + separator + "two";
			edit(0, 0, text, revision);
			expect(native()).toMatchObject({
				text: "one\ntwo",
				start: 7,
				end: 7,
			});
			edit(text.length, text.length, "!", revision);
			expect(native()).toMatchObject({
				text: "one\ntwo!",
				start: 8,
				end: 8,
			});
			const pending = surface.flush(native().ack);
			render();
			await expect(pending).resolves.toBe(false);
		},
	);

	it("N1: maps a stale range within pasted lines across each CRLF", async () => {
		const { edit, native } = await open();
		edit(0, 0, "[]");
		const { revision } = native();
		edit(1, 1, "a\r\n🌊b\r\nc", revision);
		edit(6, 7, "!", revision);
		expect(native()).toMatchObject({
			text: "[a\n🌊!\nc]",
			start: 6,
			end: 6,
		});
	});

	it("N1: replaces a selection across paragraphs with multiline text in one change", async () => {
		const { native, edit, editor } = await open();
		edit(0, 0, "One\nTwo\nThree");
		let commits = 0;
		editor.on("commit", () => commits++);
		edit(1, 10, "X\nY");
		expect(commits).toBe(1);
		expect(native()).toMatchObject({ text: "OX\nYree", start: 4 });
	});

	it("N2: refuses a multiline replacement across a hidden block without editing", async () => {
		const { editor, edit, native } = await open();
		edit(0, 0, "Start\nEnd");
		insertDivider(editor, "rule");
		let commits = 0;
		editor.on("commit", () => commits++);
		edit(2, 8, "a\n\nb");
		expect(commits).toBe(0);
		expect(native().text).toBe("Start\nEnd");
	});

	it("N2: preserves structural blocks between paragraphs during selection replacement", async () => {
		const { editor, edit, native, surface } = await open();
		edit(0, 0, "Start\nEnd");
		insertDivider(editor, "rule");
		edit(0, 9, "Replacement");
		expect(native().text).toBe("Start\nEnd");
		editor.selectBlock("rule");
		surface.toggleFormat("bulletListItem");
		expect(editor.getBlock("rule")?.type).toBe("divider");
	});

	it("AX1: sends whole, bounded list levels alongside ordinary paragraphs", async () => {
		const { editor, edit, select, surface, native } = await open();
		edit(0, 0, "One\nTwo\nThree");
		select(4, 7);
		surface.toggleFormat("bulletListItem");
		const second = editor.documentState.rootBlockIds()[1];
		if (!second) throw new Error("Missing list item");
		for (const [indent, expected] of [
			[0.5, 0],
			[1.75, 1],
			[1e30, 10],
		]) {
			editor.apply([
				{ type: "set-props", blockId: second, props: { indent } },
			]);
			expect(native().runs[1]).toMatchObject({
				block: "bulletListItem",
				indent: expected,
			});
			expect(native().text).toBe("One\nTwo\nThree");
		}
	});
});
