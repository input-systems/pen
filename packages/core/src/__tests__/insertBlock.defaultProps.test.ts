import { describe, expect, it } from "vitest";
import type * as Y from "yjs";
import { createHeadlessEditor } from "../editor/editor";
import { defineBlock } from "../schema/defineBlock";
import { prop } from "../schema/prop";
import { mergeSchemas, SchemaRegistryImpl } from "../schema/registry";
import { createDefaultSchema } from "./fixtures/testSchema";

// `level` defaults to 1 on `heading` and to 2 on this block.
const subheading = defineBlock("subheading", {
	props: { level: prop.enum([1, 2, 3]).default(2) },
	content: "inline",
	fieldEditor: "richtext",
});

function createEditor() {
	return createHeadlessEditor({
		schema: mergeSchemas(
			createDefaultSchema(),
			new SchemaRegistryImpl({ blocks: [subheading], inlines: [] }),
		),
	});
}

function storedProps(editor: ReturnType<typeof createEditor>, blockId: string): Y.Map<unknown> | undefined {
	const doc = editor.internals.adapter.raw<Y.Doc>(editor.internals.crdtDoc);
	const block = doc.getMap("blocks").get(blockId) as Y.Map<unknown> | undefined;
	return block?.get("props") as Y.Map<unknown> | undefined;
}

describe("insert-block and schema-default props (normalization Rule 4)", () => {
	it("Rule 4: a prop equal to the inserted type's default survives a type change later in the same apply", () => {
		const editor = createEditor();
		editor.apply(
			[
				{ type: "insert-block", blockId: "b", blockType: "heading", props: { level: 1 }, position: "last" },
				{ type: "set-props", blockId: "b", props: { type: "subheading" } },
			],
			{ origin: "user" },
		);

		expect(editor.getBlock("b")?.type).toBe("subheading");
		expect(editor.getBlock("b")?.props.level).toBe(1);
		editor.destroy();
	});

	it("Rule 4: a default prop on a block whose type stays reads its default", () => {
		const editor = createEditor();
		editor.apply(
			[{ type: "insert-block", blockId: "h", blockType: "heading", props: { level: 1 }, position: "last" }],
			{ origin: "user" },
		);

		expect(editor.getBlock("h")?.props.level).toBe(1);
		editor.destroy();
	});

	it("Rule 4, SCALE4: a prop equal to its default is not stored, and a non-default one is", () => {
		const editor = createEditor();
		editor.apply(
			[
				{ type: "insert-block", blockId: "d", blockType: "heading", props: { level: 1 }, position: "last" },
				{ type: "insert-block", blockId: "e", blockType: "heading", props: { level: 3 }, position: "last" },
			],
			{ origin: "user" },
		);

		expect(storedProps(editor, "d")?.has("level") ?? false).toBe(false);
		expect(storedProps(editor, "e")?.get("level")).toBe(3);
		editor.destroy();
	});

	it("Rule 4: a block id deleted and inserted again in one apply does not inherit the first insert's skipped props", () => {
		const editor = createEditor();
		editor.apply(
			[
				{ type: "insert-block", blockId: "b", blockType: "heading", props: { level: 1 }, position: "last" },
				{ type: "delete-block", blockId: "b" },
				{ type: "insert-block", blockId: "b", blockType: "paragraph", props: {}, position: "last" },
				{ type: "set-props", blockId: "b", props: { type: "subheading" } },
			],
			{ origin: "user" },
		);

		expect(editor.getBlock("b")?.type).toBe("subheading");
		expect(editor.getBlock("b")?.props.level).toBe(2);
		editor.destroy();
	});

	it("Rule 4: a conversion in a later apply reads the new type's default, as before", () => {
		const editor = createEditor();
		editor.apply(
			[{ type: "insert-block", blockId: "b", blockType: "heading", props: { level: 1 }, position: "last" }],
			{ origin: "user" },
		);
		editor.apply([{ type: "set-props", blockId: "b", props: { type: "subheading" } }], { origin: "user" });

		expect(editor.getBlock("b")?.props.level).toBe(2);
		editor.destroy();
	});
});
