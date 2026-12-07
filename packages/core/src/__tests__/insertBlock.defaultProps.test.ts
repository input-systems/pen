import { describe, expect, it } from "vitest";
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

describe("insert-block writes every prop it carries (normalization Rule 4)", () => {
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
});
