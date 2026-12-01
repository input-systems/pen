import { describe, expect, it } from "vitest";
import { createEditor } from "@input/pen-core";
import { createDefaultSchema } from "@input/pen-schema";
import { interopNoExtensionsPreset } from "../../../__tests__/interopCorpus";
import { htmlExporter } from "../../../html/export/exporter";
import { markdownImporter, parseMarkdownToBlocks } from "../importer";

// Issue #117: Markdown import must not join or drop text inside containers.

function parse(md: string) {
	return parseMarkdownToBlocks(md, {
		schema: createDefaultSchema(),
	} as never).map(({ type, props, content }) => ({ type, props, content }));
}

function html(md: string): string {
	const editor = createEditor({
		schema: createDefaultSchema(),
		preset: interopNoExtensionsPreset,
	});
	const placeholder = [...editor.documentState.blockOrder];
	markdownImporter.import(md, editor);
	editor.apply(
		placeholder.map((blockId) => ({
			type: "delete-block" as const,
			blockId,
		})),
	);
	return htmlExporter.export(editor) as string;
}

describe("IOP12 markdown import keeps text inside containers", () => {
	it("IOP12 blockquote paragraphs are separate lines", () => {
		const md = "> First paragraph\n>\n> Second paragraph";
		expect(parse(md)).toEqual([
			{
				type: "blockquote",
				props: {},
				content: "First paragraph\nSecond paragraph",
			},
		]);
		expect(html(md)).toBe(
			"<blockquote>First paragraph<br>Second paragraph</blockquote>",
		);
	});

	it("IOP12 nested blockquote text is a separate line", () => {
		const md = "> outer\n> > inner";
		expect(parse(md)[0]?.content).toBe("outer\ninner");
		expect(html(md)).toBe("<blockquote>outer<br>inner</blockquote>");
	});

	it("IOP12 a list item's second paragraph is its own block", () => {
		const md = "- first paragraph\n\n  second paragraph";
		expect(parse(md)).toEqual([
			{
				type: "bulletListItem",
				props: { indent: 0 },
				content: "first paragraph",
			},
			{ type: "paragraph", props: {}, content: "second paragraph" },
		]);
		expect(html(md)).toBe(
			"<ul><li>first paragraph</li></ul>\n<p>second paragraph</p>",
		);
	});

	it("IOP12 fenced code inside a list item is kept", () => {
		const md = "- item:\n\n  ```js\n  let a = 1\n  let b = 2\n  ```";
		expect(parse(md)).toEqual([
			{ type: "bulletListItem", props: { indent: 0 }, content: "item:" },
			{
				type: "codeBlock",
				props: { language: "js" },
				content: "let a = 1\nlet b = 2",
			},
		]);
		expect(html(md)).toContain(
			'<pre><code class="language-js">let a = 1\nlet b = 2</code></pre>',
		);
	});

	it("IOP12 an ordered item interrupted by a block keeps the next number", () => {
		const blocks = parse("1. one\n\n   para\n2. two");
		expect(blocks.map((block) => block.type)).toEqual([
			"numberedListItem",
			"paragraph",
			"numberedListItem",
		]);
		expect(blocks[2]?.props).toMatchObject({ start: 2 });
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
