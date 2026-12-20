import { describe, expect, it } from "vitest";

import { open } from "./surface.testHelpers";

describe("native formatting", () => {
	it("AX1: projects block alignment and inline colors across formatting changes", async () => {
		const { editor, native, select, surface } = await open();
		const first = editor.firstBlock();
		if (!first) throw new Error("Missing first block");
		const blockId = first.id;
		editor.apply([
			{ type: "set-props", blockId, props: { textAlignment: "center" } },
			{
				type: "splice-text",
				blockId,
				from: 0,
				to: 0,
				insert: "Hello",
				marks: {
					textColor: { color: "#cc3434" },
					backgroundColor: { color: "yellow" },
				},
			},
		]);
		select(1, 4);
		surface.toggleFormat("italic");
		expect(native().runs).toHaveLength(3);
		for (const run of native().runs) {
			expect(run).toMatchObject({
				textAlignment: "center",
				textColor: "#cc3434",
				backgroundColor: "yellow",
			});
		}
	});

	it("D6: toggles marks at the caret and formats links across a selection", async () => {
		const { native, edit, surface, select } = await open();
		select(0, 0);
		surface.toggleFormat("italic");
		edit(0, 0, "one");
		surface.toggleFormat("italic");
		edit(3, 3, " two");
		select(0, 3);
		surface.setLink("https://example.com");
		expect(native().runs[0]).toMatchObject({
			start: 0,
			end: 3,
			italic: true,
			link: "https://example.com",
		});
		expect(native().runs.at(-1)).toMatchObject({
			start: 3,
			end: 7,
			italic: false,
		});
		select(1, 1);
		surface.setLink(null);
		expect(native().runs[0]?.link).toBeUndefined();
	});

	it("D6: the toolbar and unlink command target the same complete link", async () => {
		const { edit, select, surface, native, format } = await open();
		const href = "https://example.com";
		edit(0, 0, "A link here");
		select(2, 6);
		surface.setLink(href);
		select(4, 6);
		surface.toggleFormat("bold");
		select(2, 7);
		expect(format().link).toBeNull();
		select(2, 2);
		expect(format().link).toBe(href);
		surface.setLink(null);
		expect(native().runs.every((run) => !run.link)).toBe(true);
		expect(native().runs.some((run) => run.bold)).toBe(true);
	});

	it("D6: typing a mark inside a link preserves its address", async () => {
		const { edit, select, surface, native } = await open();
		edit(0, 0, "ab");
		select(0, 2);
		surface.setLink("https://example.com");
		select(1, 1);
		surface.toggleFormat("bold");
		edit(1, 1, "🌊");
		expect(native().runs[1]).toMatchObject({
			start: 1,
			end: 3,
			bold: true,
			link: "https://example.com",
		});
	});

	it("D6: mixed paragraphs report which list action the toolbar will apply", async () => {
		const { edit, select, surface, format } = await open();
		edit(0, 0, "one\ntwo");
		select(0, 0);
		surface.toggleFormat("bulletListItem");
		select(0, 7);
		expect(format().bulletListItem).toBe(false);
		surface.toggleFormat("bulletListItem");
		expect(format().bulletListItem).toBe(true);
	});

	it("A3: moving the caret in the host clears the previous typing marks", async () => {
		const { editor, edit, surface, native, format } = await open();
		edit(0, 0, "hello");
		surface.toggleFormat("bold");
		const block = editor.firstBlock();
		if (!block) throw new Error("Missing first block");
		const point = { blockId: block.id, offset: 0 };
		editor.selectTextRange(point, point, { origin: "programmatic" });
		expect(format().bold).toBe(false);
		edit(0, 0, "A");
		expect(native().runs[0]?.bold).toBe(false);
	});
});

it("renders an inline node as one editable unit with its schema label", async () => {
	const { editor, native, edit, select, format } = await open();
	const blockId = editor.firstBlock()!.id;
	editor.apply([
		{
			type: "splice-text",
			blockId,
			from: 0,
			to: 0,
			insert: [
				"😀",
				{
					nodeType: "mention",
					props: { id: "contact-1", label: "Ada" },
				},
				"!",
			],
		},
	]);
	expect(native().text).toBe("😀\uFFFC!");
	expect(native().runs[1]).toMatchObject({
		start: 2,
		end: 3,
		atom: { text: "@Ada", label: "@Ada" },
	});
	select(2, 3);
	expect(format().inlineLabel).toBe("@Ada");
	edit(2, 3, "");
	expect(native().text).toBe("😀!");
});

it("changes heading level, text and highlight colors and clears a typing color", async () => {
	const { surface, edit, select, format, native } = await open();
	edit(0, 0, "hello");
	select(0, 5);
	surface.toggleFormat("heading2");
	expect(format().heading2).toBe(true);
	surface.setColor("textColor", "blue");
	surface.setColor("backgroundColor", "yellow");
	expect(native().runs[0]).toMatchObject({
		block: "heading",
		level: 2,
		textColor: "blue",
		backgroundColor: "yellow",
	});
	select(5, 5);
	surface.setColor("textColor", null);
	edit(5, 5, "!");
	expect(native().runs.at(-1)?.textColor).toBeUndefined();
	surface.toggleFormat("paragraph");
	expect(format().paragraph).toBe(true);
});
