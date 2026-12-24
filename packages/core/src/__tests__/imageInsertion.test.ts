import { yjsAdapter } from "@input/pen-yjs";
import { afterEach, describe, expect, it } from "vitest";
import {
	beforeApplyFacet,
	buildSplitBlockRecipe,
	defineExtension,
	applyImageEdit,
	createDocumentSession,
	createEditor,
	prepareImageInsertion,
	spliceInsertOp,
} from "../index";
import { createDefaultSchema } from "./fixtures/testSchema";

const images = [{ src: "asset:one", alt: "one" }, { src: "asset:two" }];
const editors: ReturnType<typeof createEditor>[] = [];
afterEach(async () => {
	await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

async function open(veto = false) {
	const editor = createEditor({
		schema: createDefaultSchema(),
		preset: {
			resolve: () => ({
				extensions: veto
					? [
							defineExtension({
								name: "veto",
								facets: [
									beforeApplyFacet.of((ops) =>
										ops.some(
											(op) =>
												op.type === "insert-block" &&
												op.blockType === "image",
										)
											? []
											: ops,
									),
								],
							}),
						]
					: [],
			}),
		},
	});
	editors.push(editor);
	await editor.whenReady();
	const id = editor.firstBlock()!.id;
	editor.apply([spliceInsertOp(id, 0, "abcde")], { origin: "user" });
	const contents = () =>
		Array.from(editor.blocks(), (block) =>
			block.type === "image" ? block.props.src : block.textContent(),
		);
	return { editor, id, contents };
}

describe("image placement", () => {
	it("N1: splits at logical offsets and preserves a marked mention in the suffix", async () => {
		const { editor, id } = await open();
		const props = { id: "ada", label: "Ada" };
		const mention = { nodeType: "mention", props };
		editor.apply([
			{
				type: "splice-text",
				blockId: id,
				from: 0,
				to: 5,
				insert: [mention, "abc", mention, "de"],
			},
			{
				type: "format-text",
				blockId: id,
				from: 4,
				to: 6,
				marks: { bold: true },
			},
		]);
		editor.selectText(id, 4, 2);
		expect(prepareImageInsertion(editor)?.(images)).toBe(true);
		const atom = { type: "mention", props };
		expect(editor.firstBlock()?.inlineDeltas()).toEqual([
			{ insert: atom },
			{ insert: "a" },
		]);
		expect(editor.lastBlock()?.inlineDeltas()).toEqual([
			{ insert: atom, attributes: { bold: true } },
			{ insert: "d", attributes: { bold: true } },
			{ insert: "e" },
		]);
	});

	it("COL4: keeps a host document session intact without awareness", async () => {
		const session = createDocumentSession({
			adapter: yjsAdapter(),
			destroyWhenIdle: true,
		});
		const editor = createEditor({
			documentSession: session,
			schema: createDefaultSchema(),
			preset: { resolve: () => ({ extensions: [] }) },
		});
		editors.push(editor);
		await editor.whenReady();
		const id = editor.firstBlock()!.id;
		editor.apply([spliceInsertOp(id, 0, "abcde")]);
		editor.selectText(id, 2, 2);
		expect(prepareImageInsertion(editor)?.(images)).toBe(true);
		expect(editor.getBlock(id)?.textContent()).toBe("abcde");
		expect(Array.from(editor.blocks(), (block) => block.type)).toEqual([
			"paragraph",
			"image",
			"image",
			"paragraph",
		]);
	});

	it("AN14: an unrelated new paragraph leaves a pending image target valid", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 2, 2);
		const insert = prepareImageInsertion(editor);
		editor.apply(
			[
				{
					type: "insert-block",
					blockId: "other",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
			],
			{ origin: "collaborator" },
		);
		expect(insert?.(images)).toBe(true);
		expect(contents()).toEqual(["ab", "asset:one", "asset:two", "cde", ""]);
	});

	it("AN14: preserves heading properties on a standalone split", async () => {
		const { editor } = await open();
		editor.apply([
			{
				type: "insert-block",
				blockId: "title",
				blockType: "heading",
				props: { level: 3 },
				position: "last",
			},
			spliceInsertOp("title", 0, "abcd"),
		]);
		editor.selectText("title", 2, 2);
		expect(prepareImageInsertion(editor)?.(images)).toBe(true);
		expect(editor.lastBlock()?.type).toBe("heading");
		expect(editor.lastBlock()?.props.level).toBe(3);
		expect(editor.lastBlock()?.textContent()).toBe("cd");
	});
	it("AN14: refuses an obsolete anchor after the paragraph splits", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 4, 4);
		const insert = prepareImageInsertion(editor);
		const split = buildSplitBlockRecipe({
			block: editor.getBlock(id)!,
			offset: 2,
			newBlockId: "right",
		});
		editor.apply(split.ops, { structural: split.structural });
		expect(insert?.(images)).toBe(false);
		expect(contents()).toEqual(["ab", "cde"]);
	});
	it("API10: reports a veto without moving the caret", async () => {
		const { editor, id, contents } = await open(true);
		editor.selectText(id, 2, 2);
		expect(prepareImageInsertion(editor)?.(images)).toBe(false);
		expect(contents()).toEqual(["abcde"]);
		expect(editor.selection).toMatchObject({
			focus: { blockId: id, offset: 2 },
		});
	});
	it.each([
		[1, "Yde"],
		[3, "Y"],
	] as const)(
		"IOP9: pastes across an image through suffix offset %i",
		async (offset, tail) => {
			const { editor, id, contents } = await open();
			editor.selectText(id, 2, 2);
			expect(prepareImageInsertion(editor)?.(images)).toBe(true);
			const last = editor.lastBlock()!.id;
			const blocks = ["X", "Y"].map((content) => ({
				type: "paragraph",
				props: {},
				content,
			}));
			const range = {
				anchor: { blockId: id, offset: 1 },
				focus: { blockId: last, offset },
			};
			expect(applyImageEdit(editor, range, { blocks })).toBe(true);
			expect(contents()).toEqual(["aX", tail]);
			expect(editor.selection).toMatchObject({
				focus: { blockId: editor.lastBlock()!.id, offset: 1 },
			});
		},
	);

	it("N2: replaces a selected image and refuses a move over text", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 0, 0);
		expect(prepareImageInsertion(editor)?.([{ src: "old" }])).toBe(true);
		const image = editor.firstBlock()!.id;
		expect(
			applyImageEdit(
				editor,
				{
					anchor: { blockId: id, offset: 1 },
					focus: { blockId: id, offset: 3 },
				},
				{ moveImage: image },
			),
		).toBe(false);
		editor.selectBlock(image);
		expect(prepareImageInsertion(editor)?.(images)).toBe(true);
		expect(contents()).toEqual(["asset:one", "asset:two", "abcde"]);
	});

	it("rejects invalid ranges without converting text into an image selection", async () => {
		const { editor, id, contents } = await open();
		const point = (offset: number) => ({ blockId: id, offset });
		for (const [start, end] of [
			[-1, 0],
			[1, 0],
			[3, 6],
			[1.5, 2],
		] as const) {
			expect(
				applyImageEdit(
					editor,
					{ anchor: point(start), focus: point(end) },
					{ images },
				),
			).toBe(false);
		}
		expect(
			applyImageEdit(
				editor,
				{ anchor: point(0), focus: point(1) },
				{ text: "" },
			),
		).toBe(false);
		expect(contents()).toEqual(["abcde"]);
	});

	it("splits a paragraph and inserts the whole batch in order", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 2, 2);
		expect(prepareImageInsertion(editor)?.(images)).toBe(true);
		expect(contents()).toEqual(["ab", "asset:one", "asset:two", "cde"]);
		expect(editor.selection).toMatchObject({
			type: "text",
			focus: { blockId: editor.lastBlock()?.id, offset: 0 },
		});
	});
	it("replaces a backwards selection", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 4, 1);
		expect(prepareImageInsertion(editor)?.(images)).toBe(true);
		expect(contents()).toEqual(["a", "asset:one", "asset:two", "e"]);
	});
	it("never overwrites peer text added while files are read", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 1, 4);
		const insert = prepareImageInsertion(editor);
		editor.apply([spliceInsertOp(id, 2, "PEER")], {
			origin: "collaborator",
		});
		expect(insert?.(images)).toBe(false);
		expect(contents()).toEqual(["abPEERcde"]);
	});
	it("keeps a pending paste before later typing and preserves the new caret", async () => {
		const { editor, id, contents } = await open();
		editor.selectText(id, 2, 2);
		const insert = prepareImageInsertion(editor);
		editor.apply([spliceInsertOp(id, 2, "more")], { origin: "user" });
		editor.selectText(id, 6, 6);
		expect(insert?.(images)).toBe(true);
		expect(contents()).toEqual(["ab", "asset:one", "asset:two", "morecde"]);
		expect(editor.selection).toMatchObject({
			type: "text",
			focus: { blockId: editor.lastBlock()?.id, offset: 4 },
		});
	});
	it("leaves a hidden block between the endpoints untouched", async () => {
		const { editor, id, contents } = await open();
		editor.apply(
			[
				{
					type: "insert-block",
					blockId: "rule",
					blockType: "divider",
					props: {},
					position: "last",
				},
				{
					type: "insert-block",
					blockId: "tail",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
			],
			{ origin: "user" },
		);
		editor.selectTextRange(
			{ blockId: id, offset: 1 },
			{ blockId: "tail", offset: 0 },
		);
		const before = contents();
		expect(prepareImageInsertion(editor)).toBeNull();
		expect(contents()).toEqual(before);
	});
});
