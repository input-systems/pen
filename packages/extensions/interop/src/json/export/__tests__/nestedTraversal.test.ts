import { describe, expect, it } from "vitest";
import {
	createBareInteropEditor,
	NESTED_TRAVERSAL_MARKERS,
	nestedTraversalDocumentOps,
} from "../../../__tests__/interopCorpus";
import { jsonExporter } from "../exporter";
import { jsonImporter as jsonDocumentImporter } from "../importer";

const MARKERS = NESTED_TRAVERSAL_MARKERS;

describe("JSON export nested traversal", () => {
	it("nests layout children and keeps table and list content", async () => {
		const editor = createBareInteropEditor();
		editor.apply(nestedTraversalDocumentOps());

		const json = await jsonExporter.export(editor);
		const topIds = json.blocks.map((block) => block.id);
		expect(topIds).toEqual(["h1", "toggle-1", "callout-1", "t1", "l1", "l2"]);
		expect(topIds).not.toContain("toggle-child");
		expect(topIds).not.toContain("callout-child");

		const toggle = json.blocks.find((block) => block.id === "toggle-1");
		const callout = json.blocks.find((block) => block.id === "callout-1");
		expect(toggle?.children).toHaveLength(1);
		expect(toggle?.children?.[0]?.id).toBe("toggle-child");
		expect(toggle?.children?.[0]?.content?.text).toBe(MARKERS.toggleChild);
		expect(callout?.children).toHaveLength(1);
		expect(callout?.children?.[0]?.id).toBe("callout-child");
		expect(callout?.children?.[0]?.content?.text).toBe(MARKERS.calloutChild);

		const table = json.blocks.find((block) => block.id === "t1");
		expect(table?.children?.[0]?.children?.[0]?.content?.text).toBe(
			MARKERS.tableCell,
		);

		const listTexts = json.blocks
			.filter((block) => block.type === "bulletListItem")
			.map((block) => block.content?.text);
		expect(listTexts).toEqual([MARKERS.listFirst, MARKERS.listNested]);

		editor.destroy();
	});
});

describe("JSON export nested traversal SCALE2", () => {
	it("SCALE2: keeps a children-array child that also names its parent in parentId (IOP3 round trip)", async () => {
		const document = {
			version: 1 as const,
			blocks: [
				{
					id: "toggle-1",
					type: "toggle",
					props: { open: true },
					content: { text: "Nested parent" },
					children: [
						{
							id: "toggle-child",
							type: "paragraph",
							props: { parentId: "toggle-1" },
							content: { text: "Nested child" },
						},
					],
				},
			],
		};
		const editor = createBareInteropEditor();
		jsonDocumentImporter.import(document, editor, { replace: true });
		// The importer writes the child into the toggle's children array, not
		// blockOrder, with its parentId prop kept.
		expect(editor.documentState.indexOf("toggle-child")).toBe(-1);

		const json = await jsonExporter.export(editor);
		expect(json.blocks.map((block) => block.id)).toEqual(["toggle-1"]);
		expect(json.blocks[0]?.children?.map((block) => block.id)).toEqual([
			"toggle-child",
		]);
		expect(json.blocks[0]?.children?.[0]?.content?.text).toBe("Nested child");

		editor.destroy();
	});
});
