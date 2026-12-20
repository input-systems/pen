import { expect, it } from "vitest";
import { open } from "./surface.testHelpers";

it("copies visible text and rich markup while keeping inline props private", async () => {
	const { editor, native, select, surface } = await open();
	const blockId = editor.firstBlock()!.id;
	editor.apply(
		[
			{
				type: "splice-text",
				blockId,
				from: 0,
				to: 0,
				insert: [
					"Start ",
					{
						nodeType: "mention",
						props: { id: "private", label: "Ada" },
					},
					" & end",
				],
			},
			{
				type: "format-text",
				blockId,
				from: 7,
				to: 13,
				marks: { bold: true },
			},
		],
		{ origin: "user" },
	);
	select(6, 13);
	const paste = native().clipboard!;
	expect(paste.plain).toBe("@Ada & end");
	expect(paste.html).toContain("@Ada<strong> &amp; end</strong>");
	expect(paste.html).not.toContain("private");
	surface.receive({
		start: 0,
		end: 5,
		seq: 2,
		revision: native().revision,
		paste,
	});
	expect(native().text).toBe("\uFFFC & end \uFFFC & end");
	expect(native().runs[0]?.atom?.text).toBe("@Ada");
	expect(native().runs[1]?.bold).toBe(true);
	expect(native().start).toBe(7);
	surface.receive({ history: "undo", seq: 3, revision: native().revision });
	expect(native().text).toBe("Start \uFFFC & end");
});
it("places rich lines inside text and preserves the styled suffix", async () => {
	const { edit, select, native, surface } = await open();
	edit(0, 0, "prefix tail");
	select(7, 11);
	surface.toggleFormat("italic");
	const paste = {
		plain: "A\nB",
		content: JSON.stringify([
			{ type: "heading", props: { level: 2 }, content: "A" },
			{ type: "paragraph", props: {}, content: "B" },
		]),
	};
	surface.receive({
		start: 6,
		end: 7,
		seq: 3,
		revision: native().revision,
		paste,
	});
	expect(native().text).toBe("prefixA\nBtail");
	expect(native().runs.at(-1)?.italic).toBe(true);
	expect(native().start).toBe(9);
	surface.receive({
		start: 0,
		end: 9,
		seq: 4,
		revision: native().revision,
		paste: {
			plain: "X",
			content: JSON.stringify([
				{ type: "paragraph", props: {}, content: "X" },
			]),
		},
	});
	expect(native().text).toBe("Xtail");
	expect(native().runs.at(-1)?.italic).toBe(true);
});
it("falls back to plain text without an HTML importer and refuses a blocked paste", async () => {
	let editable = true;
	const { native, surface } = await open("standalone", () => editable);
	const paste = { plain: "Hello", html: "<b>Hello</b>" };
	surface.receive({
		start: 0,
		end: 0,
		seq: 1,
		revision: native().revision,
		paste,
	});
	expect(native().text).toBe("Hello");
	editable = false;
	surface.receive({
		start: 0,
		end: 5,
		seq: 2,
		revision: native().revision,
		paste: { plain: "Oops" },
	});
	expect(native().text).toBe("Hello");
});
