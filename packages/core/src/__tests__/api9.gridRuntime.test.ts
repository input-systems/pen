import type { DiagnosticEvent } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import { createHeadlessEditor } from "../editor/editor";
import { tableGrid } from "../editor/tableGridExecutor";
import { defineBlock } from "../schema/defineBlock";
import { SchemaRegistryImpl } from "../schema/registry";

const paragraph = defineBlock("paragraph", { content: "inline" });

function editorWithTable(grid: typeof tableGrid | undefined) {
	const table = defineBlock("table", {
		content: "table",
		fieldEditor: "table",
		...(grid ? { grid } : {}),
	});
	const editor = createHeadlessEditor({
		schema: new SchemaRegistryImpl({ blocks: [paragraph, table] }),
	});
	const diagnostics: DiagnosticEvent[] = [];
	editor.on("diagnostic", (event) => {
		diagnostics.push(event);
	});
	editor.apply([
		{
			type: "insert-block",
			blockId: "t1",
			blockType: "table",
			props: {},
			position: "last",
		},
	]);
	return { editor, diagnostics };
}

describe("API9: the table grid runtime comes from the block definition", () => {
	it("API9: defineBlock carries grid, and a table block with grid: tableGrid runs grid ops", () => {
		const { editor, diagnostics } = editorWithTable(tableGrid);
		expect(editor.schema.resolve("table")?.grid).toBe(tableGrid);

		editor.apply([
			{ type: "grid", blockId: "t1", change: { kind: "insert-row", index: 2 } },
			{
				type: "splice-text",
				blockId: "t1",
				cell: { row: 0, col: 3 },
				from: 0,
				to: 0,
				insert: "x",
			},
		]);

		const table = editor.getBlock("t1")!.as("table")!;
		expect(table.tableRowCount()).toBe(3);
		expect(table.tableCell(0, 3)?.textContent()).toBe("x");
		expect(
			diagnostics.filter((d) => d.code === "grid-runtime-missing"),
		).toEqual([]);
		editor.destroy();
	});

	it("API9: a table block without a grid drops grid writes with grid-runtime-missing instead of throwing", () => {
		const { editor, diagnostics } = editorWithTable(undefined);
		const before = editor.getBlock("t1")!.as("table")!.tableRowCount();

		expect(() =>
			editor.apply([
				{
					type: "grid",
					blockId: "t1",
					change: { kind: "insert-row", index: 0 },
				},
				{
					type: "splice-text",
					blockId: "t1",
					cell: { row: 0, col: 5 },
					from: 0,
					to: 0,
					insert: "x",
				},
			]),
		).not.toThrow();

		expect(editor.getBlock("t1")!.as("table")!.tableRowCount()).toBe(before);
		expect(
			diagnostics.filter((d) => d.code === "grid-runtime-missing"),
		).toEqual([
			expect.objectContaining({ level: "warn", source: "apply", blockId: "t1" }),
			expect.objectContaining({ level: "warn", source: "apply", blockId: "t1" }),
		]);
		editor.destroy();
	});

	it("API9: converting a block to a table without a grid leaves it unseeded and reports it", () => {
		const table = defineBlock("table", { content: "table" });
		const editor = createHeadlessEditor({
			schema: new SchemaRegistryImpl({ blocks: [paragraph, table] }),
		});
		const diagnostics: DiagnosticEvent[] = [];
		editor.on("diagnostic", (event) => {
			diagnostics.push(event);
		});
		editor.apply([
			{
				type: "insert-block",
				blockId: "p1",
				blockType: "paragraph",
				props: {},
				position: "last",
			},
		]);
		editor.apply([
			{ type: "set-props", blockId: "p1", props: { type: "table" } },
		]);

		expect(editor.getBlock("p1")?.type).toBe("table");
		expect(diagnostics.map((d) => d.code)).toContain("grid-runtime-missing");
		editor.destroy();
	});
});
