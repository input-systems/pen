import { describe, expect, it } from "vitest";
import {
	createEditor,
	createHeadlessEditor,
	keyBindingPriorityToPrecedence,
	keymapFacet,
	searchControllerFacet,
} from "@input/pen-core";
import type { Extension, KeyBinding } from "@input/pen-types";
import { getSearchController, searchExtension } from "../index";
import { defaultSchema } from "@input/pen-schema";

describe("@input/pen-search extension", () => {
	it("SM2: getSearchController keeps its documented name and resolves through the facet", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		expect(getSearchController(editor)).toBe(
			editor.facet(searchControllerFacet),
		);
		expect(
			getSearchController(createEditor({ schema: defaultSchema })),
		).toBeNull();
	});

	it("registers a controller and finds matches across blocks", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const firstBlockId = editor.firstBlock()!.id;
		const secondBlockId = "b2";

		editor.apply(
			[
				{
					type: "splice-text",
					blockId: firstBlockId,
					from: 0,
					to: 0,
					insert: "hello world",
				},
				{
					type: "insert-block",
					blockId: secondBlockId,
					blockType: "paragraph",
					props: {},
					position: { after: firstBlockId },
				},
				{
					type: "splice-text",
					blockId: secondBlockId,
					from: 0,
					to: 0,
					insert: "hello again",
				},
			],
			{ origin: "user" },
		);

		const controller = getSearchController(editor);
		expect(controller).toBeTruthy();

		controller?.open();
		controller?.setQuery("hello");

		const state = controller?.getState();
		expect(state?.matches).toHaveLength(2);
		expect(state?.matches.map((match) => match.blockId)).toEqual([
			firstBlockId,
			secondBlockId,
		]);
		expect(editor.getDecorations().decorations).toHaveLength(2);

		editor.destroy();
	});

	it("navigates matches and replaces the active match", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const blockId = editor.firstBlock()!.id;

		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: "alpha beta alpha",
				},
			],
			{ origin: "user" },
		);

		const controller = getSearchController(editor);
		controller?.setQuery("alpha");
		controller?.next();

		expect(editor.selection).toMatchObject({
			type: "text",
			anchor: { blockId, offset: 11 },
			focus: { blockId, offset: 16 },
		});

		controller?.setReplaceText("omega");
		controller?.replace();

		expect(editor.getBlock(blockId)?.textContent()).toBe(
			"alpha beta omega",
		);

		editor.destroy();
	});

	it("N1: replacing matches across formatting runs never consumes an atom", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const blockId = editor.firstBlock()!.id;
		const props = { id: "ada", label: "Ada" };
		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: ["world", { nodeType: "mention", props }, "world"],
				},
				{
					type: "format-text",
					blockId,
					from: 6,
					to: 8,
					marks: { bold: true },
				},
			],
			{ origin: "user" },
		);
		const controller = getSearchController(editor)!;
		controller.setQuery("worldworld");
		expect(controller.getState().matches).toHaveLength(0);
		controller.setQuery("world");
		expect(controller.getState().matches).toMatchObject([
			{ index: 0, from: 0, to: 5 },
			{ index: 1, from: 6, to: 11 },
		]);
		controller.setReplaceText("x");
		controller.replaceAll();
		expect(editor.firstBlock()!.inlineDeltas()).toMatchObject([
			{ insert: "x" },
			{ insert: { type: "mention", props } },
			{ insert: "x" },
		]);
		editor.destroy();
	});

	it("replaces all matches in descending offset order", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const blockId = editor.firstBlock()!.id;

		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: "aa aa aa",
				},
			],
			{ origin: "user" },
		);

		const controller = getSearchController(editor);
		controller?.setQuery("aa");
		controller?.setReplaceText("z");
		controller?.replaceAll();

		expect(editor.getBlock(blockId)?.textContent()).toBe("z z z");
		expect(controller?.getState().matches).toHaveLength(0);

		editor.destroy();
	});

	it("finds and replaces matches inside table cells", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const tableBlockId = "table-1";

		editor.apply(
			[
				{
					type: "insert-block",
					blockId: tableBlockId,
					blockType: "table",
					props: {},
					position: "last",
				},
				{
					type: "splice-text",
					blockId: tableBlockId,
					cell: { row: 0, col: 0 },
					from: 0,
					to: 0,
					insert: "hello table",
				},
			],
			{ origin: "user" },
		);

		const controller = getSearchController(editor);
		controller?.setQuery("hello");

		const state = controller?.getState();
		expect(state?.matches).toHaveLength(1);
		expect(state?.matches[0]).toMatchObject({
			kind: "table-cell",
			blockId: tableBlockId,
			row: 0,
			col: 0,
		});

		controller?.setReplaceText("hi");
		controller?.replace();

		expect(
			editor
				.getBlock(tableBlockId)!
				.as("table")
				?.tableCell(0, 0)
				?.textContent(),
		).toBe("hi table");

		editor.destroy();
	});

	it("navigates table-cell matches by selecting the active cell without inline decorations", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const tableBlockId = "table-1";

		editor.apply(
			[
				{
					type: "insert-block",
					blockId: tableBlockId,
					blockType: "table",
					props: {},
					position: "last",
				},
				{
					type: "splice-text",
					blockId: tableBlockId,
					cell: { row: 0, col: 0 },
					from: 0,
					to: 0,
					insert: "alpha one",
				},
				{
					type: "splice-text",
					blockId: tableBlockId,
					cell: { row: 1, col: 0 },
					from: 0,
					to: 0,
					insert: "alpha two",
				},
			],
			{ origin: "user" },
		);

		const controller = getSearchController(editor);
		controller?.open();
		controller?.setQuery("alpha");
		controller?.next();

		expect(editor.selection).toMatchObject({
			type: "cell",
			blockId: tableBlockId,
			anchor: { row: 1, col: 0 },
			head: { row: 1, col: 0 },
		});
		expect(editor.getDecorations().decorations).toHaveLength(0);

		editor.destroy();
	});

	it("tracks open and close state", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});

		const controller = getSearchController(editor);
		expect(controller?.getState().open).toBe(false);

		controller?.open();
		expect(controller?.getState().open).toBe(true);

		controller?.close();
		expect(controller?.getState().open).toBe(false);

		editor.destroy();
	});

	it("clears search decorations when closed", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [searchExtension()],
		});
		const blockId = editor.firstBlock()!.id;

		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: "alpha beta alpha",
				},
			],
			{ origin: "user" },
		);

		const controller = getSearchController(editor);
		controller?.open();
		controller?.setQuery("alpha");

		expect(editor.getDecorations().decorations).toHaveLength(2);

		controller?.close();

		expect(editor.getDecorations().decorations).toHaveLength(0);

		editor.destroy();
	});

	it("K1: undeclared-priority search bindings stay at the shim default of 300", () => {
		const extension = searchExtension();
		expect("keyBindings" in extension).toBe(false);
		expect(
			extension.facets
				?.filter((provider) => provider.facetName === "pen.keymap")
				.every((provider) => provider.precedence === "default"),
		).toBe(true);

		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [extension],
		});
		const searchKeys = editor.facet(keymapFacet).map((binding) => ({
			key: binding.key,
			priority: binding.priority ?? 300,
			precedence: keyBindingPriorityToPrecedence(binding.priority ?? 300),
		}));
		expect(searchKeys).toEqual([
			{ key: "Mod-f", priority: 300, precedence: "default" },
			{ key: "Mod-g", priority: 300, precedence: "default" },
			{ key: "Shift-Mod-g", priority: 300, precedence: "default" },
			{ key: "Enter", priority: 300, precedence: "default" },
			{ key: "Shift-Enter", priority: 300, precedence: "default" },
			{ key: "Escape", priority: 300, precedence: "default" },
		]);
		editor.destroy();
	});

	it("K1: a priority-100 competitor still precedes search's default-300 Mod-f", () => {
		let winner: string | null = null;
		const competitor: Extension = {
			name: "search-keymap-competitor",
			version: "0.0.0",
			facets: [
				keymapFacet.of(
					[
						{
							key: "Mod-f",
							priority: 100,
							handler: () => {
								winner = "highest";
								return true;
							},
						} satisfies KeyBinding,
					],
					"highest",
				),
			],
		};

		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [searchExtension(), competitor],
		});

		const modF = editor
			.facet(keymapFacet)
			.filter((binding) => binding.key === "Mod-f");
		expect(modF).toHaveLength(2);
		expect(modF.map((binding) => binding.priority ?? 300)).toEqual([
			100, 300,
		]);

		for (const binding of modF) {
			if (binding.handler(editor, {} as KeyboardEvent)) {
				if (winner === null) winner = "search";
				break;
			}
		}
		expect(winner).toBe("highest");
		editor.destroy();
	});
});
