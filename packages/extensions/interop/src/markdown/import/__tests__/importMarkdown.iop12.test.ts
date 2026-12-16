import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Editor } from "@input/pen-types";
import { createBareInteropEditor } from "../../../__tests__/interopCorpus";
import { htmlExporter } from "../../../html/export/exporter";
import { parseHtmlToBlocks } from "../../../html/import/importer";
import { markdownExporter } from "../../export";
import { markdownImporter } from "../importer";

let editor: Editor;

beforeEach(() => {
	editor = createBareInteropEditor();
});

afterEach(async () => {
	await editor.destroy();
});

function parse(md: string) {
	return markdownImporter
		.parse(md, editor)
		.map(({ type, props, content }) => ({
			type,
			props,
			content,
		}));
}

function html(md: string) {
	markdownImporter.import(md, editor);
	return htmlExporter.export(editor);
}

describe("IOP12 markdown import keeps text inside containers", () => {
	it.each([
		[
			"> First paragraph\n>\n> Second paragraph",
			"blockquote",
			"paragraph",
			"Second paragraph",
			"<blockquote><p>First paragraph</p><p>Second paragraph</p></blockquote>",
		],
		[
			"> outer\n> > inner",
			"blockquote",
			"blockquote",
			"inner",
			"<blockquote><p>outer</p><blockquote>inner</blockquote></blockquote>",
		],
		[
			"- first paragraph\n\n  second paragraph",
			"bulletListItem",
			"paragraph",
			"second paragraph",
			"<ul><li>first paragraph<p>second paragraph</p></li></ul>",
		],
		[
			"- item:\n\n  ```js\n  let a = 1\n  let b = 2\n  ```",
			"bulletListItem",
			"codeBlock",
			"let a = 1\nlet b = 2",
			'<ul><li>item:<pre><code class="language-js">let a = 1\nlet b = 2</code></pre></li></ul>',
		],
	])(
		"IOP12 keeps child blocks across Markdown import and export for %s",
		(md, parent, child, content, expectedHtml) => {
			const blocks = markdownImporter.parse(md, editor);
			expect(blocks).toMatchObject([
				{ type: parent, children: [{ type: child, content }] },
			]);
			expect(html(md)).toBe(expectedHtml);
			const root = editor.firstBlock()!;
			expect(editor.documentState.rootBlockIds()).toEqual([root.id]);
			expect(root.children.map((block) => block.textContent())).toEqual([
				content,
			]);
			expect(
				markdownImporter.parse(
					String(markdownExporter.export(editor)),
					editor,
				),
			).toEqual(blocks);
		},
	);

	it("IOP12 a multi-digit ordered item keeps its child and the next number", () => {
		const md = "10. one\n\n    para\n11. two";
		expect(html(md)).toBe(
			'<ol start="10"><li>one<p>para</p></li><li>two</li></ol>',
		);
		expect(markdownExporter.export(editor)).toBe(md);
	});

	it("IOP12 resumes the outer list after a nested continuation", () => {
		const md = "5. first\n   1. nested\n\n      continuation\n6. second";
		expect(html(md)).toBe(
			'<ol start="5"><li>first<ol><li>nested<p>continuation</p></li></ol></li><li>second</li></ol>',
		);
		expect(
			markdownImporter.parse(
				String(markdownExporter.export(editor)),
				editor,
			),
		).toEqual(markdownImporter.parse(md, editor));
	});

	it("IOP12 keeps text in an HTML block inside a list", () => {
		expect(html("- first\n\n  <div>second</div>")).toBe(
			"<ul><li>first<p>second</p></li></ul>",
		);
	});

	it("IOP12 keeps nested lists and continuation blocks in order", () => {
		const md = "- [x] task\n  - nested\n\n  > quoted\n\n  last";
		const blocks = markdownImporter.parse(md, editor);
		expect(blocks).toMatchObject([
			{
				type: "checkListItem",
				props: { checked: true },
				content: "task",
				children: [
					{ type: "bulletListItem", content: "nested" },
					{ type: "blockquote", content: "quoted" },
					{ type: "paragraph", content: "last" },
				],
			},
		]);
		expect(html(md)).toContain(
			"task<ul><li>nested</li></ul>\n<blockquote>quoted</blockquote>\n<p>last</p></li></ul>",
		);
		expect(
			markdownImporter.parse(
				String(markdownExporter.export(editor)),
				editor,
			),
		).toEqual(blocks);
	});

	it("IOP12 a range inside a quote only exports the selected child", () => {
		markdownImporter.import("> first\n>\n> second\n>\n> third", editor);
		const id = editor.firstBlock()!.children[0]!.id;
		expect(
			markdownExporter.export(editor, {
				extra: { range: { startBlockId: id, endBlockId: id } },
			}),
		).toBe("second");
	});

	it.each([
		["two trailing spaces", "line one  \nline two"],
		["backslash", "line one\\\nline two"],
		["inline <br>", "line one<br>line two"],
	])("IOP12 hard break (%s) imports as \\n and exports as <br>", (_, md) => {
		expect(parse(md)).toEqual([
			{ type: "paragraph", props: {}, content: "line one\nline two" },
		]);
		expect(html(md)).toBe("<p>line one<br>line two</p>");
	});

	it("IOP12 keeps mark offsets across breaks and quote paragraphs", () => {
		const md = "> **one**<br/>*two*\n>\n> **three**";
		const quote = markdownImporter.parse(md, editor)[0]!;
		expect(quote.marks).toEqual([
			{ type: "bold", start: 0, end: 3 },
			{ type: "italic", start: 4, end: 7 },
		]);
		expect(quote.children?.[0]?.marks).toEqual([
			{ type: "bold", start: 0, end: 5 },
		]);
		expect(html(md)).toBe(
			"<blockquote><p><strong>one</strong><br><em>two</em></p><p><strong>three</strong></p></blockquote>",
		);
	});

	it("IOP12 preserves GFM column alignment in both table sections", async () => {
		const md = "| L | C | R |\n|:--|:-:|--:|\n| a | b | c |";
		expect(parse(md)[0]?.props).toMatchObject({
			columnAlignments: ["left", "center", "right"],
		});
		const exported = await html(md);
		expect(parseHtmlToBlocks(exported, editor)[0]?.props).toMatchObject({
			columnAlignments: ["left", "center", "right"],
		});
		expect(exported).toBe(
			'<table><thead><tr><th align="left">L</th><th align="center">C</th><th align="right">R</th></tr></thead><tbody><tr><td align="left">a</td><td align="center">b</td><td align="right">c</td></tr></tbody></table>',
		);
		expect(markdownExporter.export(editor)).toContain(
			"| :--- | :---: | ---: |",
		);
	});

	it("IOP12 PR8 keeps alignment with the original columns across edits", () => {
		markdownImporter.import(
			"| L | C | R |\n|:--|:-:|--:|\n| a | b | c |",
			editor,
		);
		const table = editor.firstBlock()!;
		editor.apply(
			[
				{
					type: "grid",
					blockId: table.id,
					change: { kind: "insert-column", index: 1 },
				},
			],
			{ origin: "user" },
		);
		expect(table.props.columnAlignments).toEqual([
			"left",
			"default",
			"center",
			"right",
		]);
		editor.apply(
			[
				{
					type: "grid",
					blockId: table.id,
					change: { kind: "delete-column", index: 0 },
				},
			],
			{ origin: "user" },
		);
		expect(htmlExporter.export(editor)).toContain(
			'<td></td><td align="center">b</td><td align="right">c</td>',
		);
	});

	it("IOP12 keeps default columns unstyled between explicit ones", () => {
		const md = "| A | B | C |\n|:--|---|--:|\n| 1 | 2 | 3 |";
		expect(html(md)).toContain(
			'<td align="left">1</td><td>2</td><td align="right">3</td>',
		);
		expect(markdownExporter.export(editor)).toContain(
			"| :--- | --- | ---: |",
		);
	});

	it("IOP12 keeps a quoted footnote label and paragraph breaks", () => {
		const md = "> first[^a]\n>\n> [^a]: note\n>\n>     also";
		expect(html(md)).toBe(
			"<blockquote><p>first[^a]</p><p>[^a]: note</p>\n<p>also</p></blockquote>",
		);
	});

	it("IOP12 footnotes are kept as literal text", () => {
		const md = "Text[^1].\n\n[^1]: The note.";
		expect(parse(md).map((block) => block.content)).toEqual([
			"Text[^1].",
			"[^1]: The note.",
		]);
		expect(html(md)).toBe("<p>Text[^1].</p>\n<p>[^1]: The note.</p>");
	});
});

describe("IOP3 HTML export keeps the ordered list start", () => {
	it('IOP3 a list starting at 5 exports <ol start="5">', () => {
		const md = "5. five\n6. six";
		expect(parse(md)[0]?.props).toMatchObject({ start: 5 });
		expect(html(md)).toBe('<ol start="5"><li>five</li><li>six</li></ol>');
	});
});
