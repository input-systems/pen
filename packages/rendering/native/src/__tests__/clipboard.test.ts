import { deriveContentMoves, repairAnchor } from "@input/pen-core";
import { expect, it, vi } from "vitest";
import { open } from "./surface.testHelpers";

it("SEC1 copies links through the editor URL policy", async () => {
	const { native, edit, select, surface } = await open();
	edit(0, 0, "Docs");
	select(0, 4);
	surface.setLink("/guide");
	expect(native().clipboard?.html).toContain('href="/guide"');
});

it("copies the displayed label when an inline schema has no text serializer", async () => {
	const { editor, native, select } = await open();
	const resolve = editor.schema.resolveInline.bind(editor.schema);
	const schema = resolve("mention")!;
	const spy = vi
		.spyOn(editor.schema, "resolveInline")
		.mockImplementation((type) =>
			type === "mention"
				? { ...schema, serialize: {}, a11y: { label: "Ada" } }
				: resolve(type),
		);
	try {
		editor.apply(
			[
				{
					type: "splice-text",
					blockId: editor.firstBlock()!.id,
					from: 0,
					to: 0,
					insert: [
						{
							nodeType: "mention",
							props: { id: "private", label: "Ada" },
						},
					],
				},
			],
			{ origin: "user" },
		);
		select(0, 1);
		expect(native().runs[0]?.atom?.text).toBe("Ada");
		expect(native().clipboard?.plain).toBe("Ada");
	} finally {
		spy.mockRestore();
	}
});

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

it("IOP9 keeps the caret after the last line of a plain text fallback", async () => {
	const { native, edit, surface } = await open();
	edit(0, 0, "a suffix");
	surface.receive({
		start: 0,
		end: 1,
		seq: 2,
		revision: native().revision,
		paste: { plain: "ABC\nD", html: "<b>ABC</b><br>D" },
	});
	expect(native().text).toBe("ABC\nD suffix");
	expect(native().start).toBe(5);
	expect(native().end).toBe(5);
});

it("IOP9 keeps all pasted lines under the caret's parent", async () => {
	const { editor, native, surface } = await open();
	const parent = editor.firstBlock()!.id;
	editor.apply(
		[
			{
				type: "insert-block",
				blockId: "child",
				blockType: "paragraph",
				props: {},
				position: { parent, index: 0 },
			},
		],
		{ origin: "user" },
	);
	const at = native().text.length;
	surface.receive({
		start: at,
		end: at,
		seq: 1,
		revision: native().revision,
		paste: {
			plain: "A\nB\nC",
			content: JSON.stringify(
				["A", "B", "C"].map((content) => ({
					type: "paragraph",
					content,
				})),
			),
		},
	});
	expect(native().text).toBe("\nA\nB\nC");
	expect(editor.documentState.childrenOf(parent)).toHaveLength(3);
});

const richLines = {
	plain: "A\nXYZ",
	content: JSON.stringify(
		["A", "XYZ"].map((text) => ({
			type: "paragraph",
			props: {},
			segments: [{ type: "text", text, attributes: { bold: true } }],
		})),
	),
};

it("AN14 repairs a suffix anchor before inserting into the split tail, in one undo step", async () => {
	const { native, editor, surface, edit } = await open();
	edit(0, 0, "abcdef");
	let tail = editor.anchors.create(
		{ blockId: editor.firstBlock()!.id, offset: 5 },
		1,
	)!;
	const off = editor.on("commit", ({ summary }) => {
		tail = repairAnchor(
			editor,
			tail,
			deriveContentMoves(summary, undefined),
		);
	});
	surface.receive({
		seq: 2,
		revision: native().revision,
		start: 2,
		end: 2,
		paste: richLines,
	});
	off();
	expect(native().text).toBe("abA\nXYZcdef");
	expect(editor.anchors.resolve(tail)).toMatchObject({
		blockId: editor.lastBlock()!.id,
		offset: 6,
	});
	surface.receive({ seq: 3, revision: native().revision, history: "undo" });
	expect(native().text).toBe("abcdef");
});

it.each([1, 3])(
	"C2 keeps typing at the paste caret before UIKit renders a replacement ending at %i",
	async (end) => {
		const { native, surface, edit } = await open();
		edit(0, 0, "abcd");
		const { revision } = native();
		surface.receive({ seq: 2, revision, start: 1, end, paste: richLines });
		surface.receive({
			seq: 3,
			revision,
			start: 1,
			end,
			text: "!",
			selectionStart: 2,
			selectionEnd: 2,
		});
		surface.receive({
			seq: 4,
			revision,
			start: 2,
			end: 2,
			text: "?",
			selectionStart: 3,
			selectionEnd: 3,
		});
		expect(native()).toMatchObject({
			text: "aA\nXYZ!?" + "abcd".slice(end),
			start: 8,
			end: 8,
		});
	},
);

it("C2 refuses stale paste over a peer's same-width inline replacement", async () => {
	const { editor, native, surface, peer, merge } = await open();
	const blockId = editor.firstBlock()!.id;
	const mention = (label: string) => ({
		nodeType: "mention",
		props: { id: label, label },
	});
	editor.apply([
		{
			type: "splice-text",
			blockId,
			from: 0,
			to: 0,
			insert: mention("Ada"),
		},
	]);
	const other = await peer();
	const { revision } = native();
	other.editor.apply([
		{
			type: "splice-text",
			blockId,
			from: 0,
			to: 1,
			insert: mention("Bea"),
		},
	]);
	merge(other.doc);
	expect(native().runs[0]?.atom?.text).toBe("@Bea");
	surface.receive({ seq: 1, revision, start: 0, end: 1, paste: richLines });
	expect(native().runs[0]?.atom?.text).toBe("@Bea");
});

it.each([
	[2, 2, "abA\nXYZil"],
	[2, 4, "abA\nXYZ"],
	[0, 2, "A\nXYZil"],
	[0, 4, "A\nXYZ"],
] as const)(
	"IOP9 joins rich lines across a photo from offset %i to %i",
	async (start, end, expected) => {
		const { editor, native, surface, edit } = await open();
		edit(0, 0, "abcd\ntail");
		editor.apply([
			{
				type: "insert-block",
				blockType: "image",
				blockId: "pic",
				props: { src: "asset:one" },
				position: { after: editor.firstBlock()!.id },
			},
		]);
		const original = native().text;
		expect(original).toBe("abcd\n\uFFFC\ntail");
		surface.receive({
			seq: 2,
			revision: native().revision,
			start,
			end: original.indexOf("tail") + end,
			paste: richLines,
		});
		expect(native().text).toBe(expected);
		expect(native().start).toBe(start + richLines.plain.length);
		expect(native().runs.find((run) => run.start === start + 2)?.bold).toBe(
			true,
		);
		if (end === 2) expect(native().runs.at(-1)?.bold).not.toBe(true);
		surface.receive({
			seq: 3,
			revision: native().revision,
			history: "undo",
		});
		expect(native().text).toBe(original);
	},
);

it.each(["first", "last"] as const)(
	"replaces a selection including the %s photo with formatted lines",
	async (position) => {
		const { editor, native, surface, edit } = await open();
		edit(0, 0, "text");
		editor.apply([
			{
				type: "insert-block",
				blockType: "image",
				blockId: "pic",
				props: { src: "asset:one" },
				position,
			},
		]);
		const original = native().text;
		surface.receive({
			seq: 2,
			revision: native().revision,
			start: 0,
			end: original.length,
			paste: richLines,
		});
		expect(native().text).toBe(richLines.plain);
		expect(native().runs.at(-1)?.bold).toBe(true);
		expect(native().start).toBe(richLines.plain.length);
		surface.receive({
			seq: 3,
			revision: native().revision,
			history: "undo",
		});
		expect(native().text).toBe(original);
	},
);

it.each(["text", "photo"] as const)(
	"replaces selected %s with rich lines in a single undo step",
	async (kind) => {
		const { editor, surface, edit, native } = await open();
		edit(0, 0, "text");
		if (kind === "photo")
			editor.apply([
				{
					type: "insert-block",
					blockType: "image",
					blockId: "pic",
					props: { src: "asset:one" },
					position: "first",
				},
			]);
		const original = native().text;
		surface.receive({
			seq: 2,
			revision: native().revision,
			start: 0,
			end: kind === "photo" ? 1 : 2,
			paste: richLines,
		});
		expect(native().text).toBe(
			richLines.plain + (kind === "photo" ? "\ntext" : "xt"),
		);
		expect(native().runs[0]?.bold).toBe(true);
		surface.receive({
			seq: 3,
			revision: native().revision,
			history: "undo",
		});
		expect(native().text).toBe(original);
	},
);
