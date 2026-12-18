import { describe, expect, it } from "vitest";
import { createEditor, sliceInlineDeltas } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import type { Editor, InlineDelta, InlineSchema } from "@input/pen-types";
import { handleCopy } from "../field-editor/clipboard";
import { serializeDeltasToFormat } from "../utils/clipboardSerialization";
import { PEN_CLIPBOARD_JSON_MIME, type Delta } from "../utils/clipboardPayload";
import { createClipboardEvent } from "./clipboardSerialization.testHelpers";

const noDefaultExtensionsPreset = {
	resolve() {
		return { extensions: [] };
	},
};

const mentionEmbed: InlineDelta = {
	insert: { type: "mention", props: { id: "user-1", label: "Ada" } },
};

const helloChipWorld: InlineDelta[] = [
	{ insert: "hello " },
	mentionEmbed,
	{ insert: " world" },
];

function stubEditor(schema = defaultSchema): Editor {
	return {
		schema,
		facet: () => undefined,
	} as unknown as Editor;
}

const toolChip: InlineSchema = {
	type: "toolChip",
	kind: "node",
	propSchema: {
		name: { type: "string", default: "" },
	},
	serialize: {
		toText: (props) => `@tool:${String(props.name ?? "")}`,
		toMarkdown: (_, props) => `**@tool:${String(props.name ?? "")}**`,
	},
};

describe("IOP7 clipboard inline-atom slice", () => {
	it("IOP7 copies the same logical slice into JSON and text in reverse order", () => {
		const editor = createEditor({ schema: defaultSchema });
		const blockId = editor.firstBlock()!.id;
		const chip = {
			nodeType: "mention",
			props: { id: "ada", label: "Ada" },
		};
		editor.apply([
			{
				type: "splice-text",
				blockId,
				from: 0,
				to: 0,
				insert: [chip, "abc"],
			},
			{
				type: "insert-block",
				blockId: "tail",
				blockType: "paragraph",
				props: {},
				position: "last",
			},
			{
				type: "splice-text",
				blockId: "tail",
				from: 0,
				to: 0,
				insert: ["xy", chip],
			},
		]);
		const { event, get } = createClipboardEvent();
		editor.selectText(blockId, 2, 1);
		handleCopy(editor, event);
		expect(JSON.parse(get(PEN_CLIPBOARD_JSON_MIME)).blocks).toMatchObject([
			{ content: "a", deltas: [{ insert: "a" }], isPartial: true },
		]);
		expect(get("text/plain")).toBe("a");

		editor.selectTextRange(
			{ blockId: "tail", offset: 2 },
			{ blockId, offset: 2 },
		);
		handleCopy(editor, event);
		expect(JSON.parse(get(PEN_CLIPBOARD_JSON_MIME)).blocks).toMatchObject([
			{ content: "bc", deltas: [{ insert: "bc" }], isPartial: true },
			{ content: "xy", deltas: [{ insert: "xy" }], isPartial: true },
		]);
		expect(get("text/plain")).toBe("bc\nxy");
		editor.destroy();
	});

	it("IOP7: sliceInlineDeltas keeps an embed that falls inside [from, to)", () => {
		expect(sliceInlineDeltas(helloChipWorld, 0, 13)).toEqual(
			helloChipWorld,
		);
		expect(sliceInlineDeltas(helloChipWorld, 6, 7)).toEqual([mentionEmbed]);
		expect(sliceInlineDeltas(helloChipWorld, 0, 6)).toEqual([
			{ insert: "hello " },
		]);
		expect(sliceInlineDeltas(helloChipWorld, 7, 13)).toEqual([
			{ insert: " world" },
		]);
		expect(sliceInlineDeltas(helloChipWorld, 3, 10)).toEqual([
			{ insert: "lo " },
			mentionEmbed,
			{ insert: " wo" },
		]);
	});

	it("IOP7: sliceInlineDeltas keeps offset math when an embed sits in the range", () => {
		const sliced = sliceInlineDeltas(helloChipWorld, 0, 8);
		expect(sliced).toEqual([
			{ insert: "hello " },
			mentionEmbed,
			{ insert: " " },
		]);
	});
});

describe("IOP8 clipboard inline-atom interchange text", () => {
	it("IOP8: serializeDeltasToFormat emits host toText on the text path", () => {
		const schema = defaultSchema.extend([toolChip]);
		const deltas: Delta[] = [
			{ insert: "hello " },
			{ insert: { type: "toolChip", props: { name: "search" } } },
			{ insert: " world" },
		];

		expect(
			serializeDeltasToFormat(deltas, stubEditor(schema), "text"),
		).toBe("hello @tool:search world");
	});

	it("IOP8: serializeDeltasToFormat emits toMarkdown / escaped toText on html", () => {
		const schema = defaultSchema.extend([toolChip]);
		const deltas: Delta[] = [
			{ insert: "hello " },
			{ insert: { type: "toolChip", props: { name: "search" } } },
			{ insert: " world" },
		];

		expect(
			serializeDeltasToFormat(deltas, stubEditor(schema), "markdown"),
		).toBe("hello **@tool:search** world");
		expect(
			serializeDeltasToFormat(deltas, stubEditor(schema), "html"),
		).toBe("hello @tool:search world");
	});

	it("IOP8: atoms with no serialize hook stay skipped", () => {
		const silentChip: InlineSchema = {
			type: "silentChip",
			kind: "node",
			propSchema: {},
			serialize: {},
		};
		const schema = defaultSchema.extend([silentChip]);
		const deltas: Delta[] = [
			{ insert: "hello " },
			{ insert: { type: "silentChip", props: {} } },
			{ insert: " world" },
		];

		expect(
			serializeDeltasToFormat(deltas, stubEditor(schema), "text"),
		).toBe("hello  world");
		expect(
			serializeDeltasToFormat(deltas, stubEditor(schema), "markdown"),
		).toBe("hello  world");
		expect(
			serializeDeltasToFormat(deltas, stubEditor(schema), "html"),
		).toBe("hello  world");
	});

	it("SEC5: atom toText is HTML-escaped when used as the html fallback", () => {
		const hostileChip: InlineSchema = {
			type: "hostileChip",
			kind: "node",
			propSchema: {},
			serialize: {
				toText: () => `<img src=x onerror=alert(1)>`,
			},
		};
		const schema = defaultSchema.extend([hostileChip]);
		const html = serializeDeltasToFormat(
			[{ insert: { type: "hostileChip", props: {} } }],
			stubEditor(schema),
			"html",
		);

		expect(html).toBe("&lt;img src=x onerror=alert(1)&gt;");
		expect(html).not.toContain("<img");
	});

	it("IOP8: copy writes host toText into text/plain for hello <atom> world", () => {
		const schema = defaultSchema.extend([toolChip]);
		const editor = createEditor({
			schema,
			preset: noDefaultExtensionsPreset,
		});
		const blockId = editor.firstBlock()!.id;
		editor.apply([
			{
				type: "splice-text",
				blockId,
				from: 0,
				to: 0,
				insert: [
					"hello ",
					{ nodeType: "toolChip", props: { name: "search" } },
					" world",
				],
			},
		]);
		editor.selectText(blockId, 0, editor.getBlock(blockId)!.length());

		const { event, get } = createClipboardEvent();
		handleCopy(editor, event);

		expect(get("text/plain")).toBe("hello @tool:search world");
		editor.destroy();
	});
});
