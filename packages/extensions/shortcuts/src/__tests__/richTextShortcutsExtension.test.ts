import { describe, expect, it, vi } from "vitest";
import {
	commandHandler,
	createEditor,
	createHeadlessEditor,
	defineExtension,
	getCommandRegistry,
	keymapFacet,
	toggleMark,
	type ToggleMarkParam,
} from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import {
	FIELD_EDITOR_SLOT_KEY,
	type Editor,
	type FacetProvider,
	type KeyBinding,
} from "@input/pen-types";
import {
	richTextShortcutsExtension,
	setInlineMark,
	toggleInlineMark,
} from "../index";

const RICH_TEXT_MARK_KEYS = ["Mod-b", "Mod-i", "Mod-u"] as const;

const TABLE_ID = "t";
const CELL = { row: 0, col: 0 };

/** An edited table cell: a `cell` selection carrying an in-cell text range (FE6). */
function cellEditor(facets: FacetProvider[]): Editor {
	const editor = createHeadlessEditor({
		schema: defaultSchema,
		extensions: [
			richTextShortcutsExtension(),
			defineExtension({ name: "host", facets }),
		],
	});
	editor.apply(
		[
			{
				type: "insert-block",
				blockId: TABLE_ID,
				blockType: "table",
				props: {},
				position: "last",
			},
			{
				type: "splice-text",
				blockId: TABLE_ID,
				cell: CELL,
				from: 0,
				to: 0,
				insert: "cell",
			},
		],
		{ origin: "user" },
	);
	editor.setSelection({
		type: "cell",
		blockId: TABLE_ID,
		anchor: CELL,
		head: CELL,
		text: { anchor: 0, focus: 4 },
	});
	return editor;
}

function cellDeltas(editor: Editor) {
	return editor
		.getBlock(TABLE_ID)
		?.as("table")
		?.tableCell(CELL.row, CELL.col)
		?.textDeltas();
}

/** Bolds the edited cell, the way a host that supports cell marks would. */
function boldCell(editor: Editor, param: ToggleMarkParam): boolean {
	const selection = editor.selection;
	if (selection?.type !== "cell" || !selection.text) return false;
	editor.apply([
		{
			type: "format-text",
			blockId: selection.blockId,
			cell: selection.anchor,
			from: Math.min(selection.text.anchor, selection.text.focus),
			to: Math.max(selection.text.anchor, selection.text.focus),
			marks: { [param.mark]: true },
		},
	]);
	return true;
}

function spyDispatch(editor: Editor): string[] {
	const registry = getCommandRegistry(editor)!;
	const dispatch = registry.dispatch.bind(registry);
	const dispatched: string[] = [];
	registry.dispatch = ((command, param, context) => {
		dispatched.push(command.name);
		return dispatch(command, param, context);
	}) as typeof registry.dispatch;
	return dispatched;
}

function binding(editor: Editor, key: string): KeyBinding {
	const found = editor
		.facet(keymapFacet)
		.find((candidate) => candidate.key === key);
	if (!found) throw new Error(`no ${key} binding`);
	return found;
}

describe("@input/pen-shortcuts", () => {
	it("creates default rich-text shortcut keymap providers", () => {
		const extension = richTextShortcutsExtension();

		expect(extension.name).toBe("rich-text-shortcuts");
		expect("keyBindings" in extension).toBe(false);
		expect(extension.facets).toHaveLength(3);
		expect(
			extension.facets?.every(
				(provider) =>
					provider.facetName === "pen.keymap" &&
					provider.precedence === "default",
			),
		).toBe(true);
	});

	it("omits a mark when its binding list is nulled", () => {
		const extension = richTextShortcutsExtension({
			bindings: { italic: null },
		});

		expect(extension.facets).toHaveLength(2);
	});

	it("a bare createEditor() does not install Mod-b / Mod-i / Mod-u", () => {
		const editor = createEditor({ schema: defaultSchema });
		const keys = new Set(
			editor.facet(keymapFacet).map((binding) => binding.key),
		);

		for (const key of RICH_TEXT_MARK_KEYS) {
			expect(keys.has(key)).toBe(false);
		}

		editor.destroy();
	});

	it("createHeadlessEditor() does not install Mod-b / Mod-i / Mod-u, including useDefaultExtensions", () => {
		const bare = createHeadlessEditor({ schema: defaultSchema });
		const withCoreFallback = createHeadlessEditor({
			schema: defaultSchema,
			useDefaultExtensions: true,
		});

		for (const editor of [bare, withCoreFallback]) {
			const keys = new Set(
				editor.facet(keymapFacet).map((binding) => binding.key),
			);
			for (const key of RICH_TEXT_MARK_KEYS) {
				expect(keys.has(key)).toBe(false);
			}
			editor.destroy();
		}
	});

	it("installing richTextShortcutsExtension() is what registers Mod-b / Mod-i / Mod-u", () => {
		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [richTextShortcutsExtension()],
		});
		const keys = new Set(
			editor.facet(keymapFacet).map((binding) => binding.key),
		);

		for (const key of RICH_TEXT_MARK_KEYS) {
			expect(keys.has(key)).toBe(true);
		}

		editor.destroy();
	});

	it("toggles bold and italic on a live selection when installed", () => {
		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [richTextShortcutsExtension()],
		});
		const blockId = editor.firstBlock()!.id;

		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
				to: 0,
				insert: "hello",
				},
			],
			{ origin: "user" },
		);
		editor.selectText(blockId, 0, 5);

		const bindings = editor.facet(keymapFacet);
		const bold = bindings.find((binding) => binding.key === "Mod-b");
		const italic = bindings.find((binding) => binding.key === "Mod-i");
		expect(bold).toBeDefined();
		expect(italic).toBeDefined();

		expect(bold!.handler(editor, {} as KeyboardEvent)).toBe(true);
		expect(editor.getBlock(blockId)?.textDeltas()).toEqual([
			{ insert: "hello", attributes: { bold: true } },
		]);

		expect(italic!.handler(editor, {} as KeyboardEvent)).toBe(true);
		expect(editor.getBlock(blockId)?.textDeltas()).toEqual([
			{ insert: "hello", attributes: { bold: true, italic: true } },
		]);

		expect(bold!.handler(editor, {} as KeyboardEvent)).toBe(true);
		expect(editor.getBlock(blockId)?.textDeltas()).toEqual([
			{ insert: "hello", attributes: { italic: true } },
		]);

		editor.destroy();
	});

	it("D6 / N1: toggles and sets marks after an atom without changing the atom", () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		const block = editor.firstBlock()!;
		const props = { id: "ada", label: "Ada" };
		editor.apply(
			[
				{
					type: "splice-text",
					blockId: block.id,
					from: 0,
					to: 0,
					insert: [{ nodeType: "mention", props }, "ABC"],
				},
			],
			{ origin: "user" },
		);
		editor.selectText(block.id, 4, 3);
		expect(toggleInlineMark(editor, "bold")).toBe(true);
		expect(block.inlineDeltas().at(-1)).toEqual({
			insert: "C",
			attributes: { bold: true },
		});
		expect(toggleInlineMark(editor, "bold")).toBe(true);
		const link = { href: "https://example.com" };
		expect(setInlineMark(editor, "link", link)).toBe(true);
		expect(block.inlineDeltas()).toEqual([
			{ insert: { type: "mention", props } },
			{ insert: "AB" },
			{ insert: "C", attributes: { link } },
		]);
		editor.destroy();
	});

	it("K1 / D2: Mod-b in an edited table cell reaches a host pen.toggleMark handler", () => {
		const host = vi.fn(boldCell);
		const editor = cellEditor([commandHandler(toggleMark, host, "highest")]);
		const bold = binding(editor, "Mod-b");

		expect(bold.command).toBe(toggleMark);
		expect(bold.handler(editor, {} as KeyboardEvent)).toBe(true);
		expect(host).toHaveBeenCalledTimes(1);
		expect(host.mock.calls[0]?.[1]).toEqual({ mark: "bold" });
		expect(cellDeltas(editor)).toEqual([
			{ insert: "cell", attributes: { bold: true } },
		]);
		editor.destroy();
	});

	it("FE6 / K1: Mod-b in a cell declines only after pen.toggleMark was attempted", () => {
		const editor = cellEditor([]);
		const dispatched = spyDispatch(editor);

		expect(binding(editor, "Mod-b").handler(editor, {} as KeyboardEvent)).toBe(
			false,
		);
		expect(dispatched).toEqual([toggleMark.name]);
		expect(cellDeltas(editor)).toEqual([{ insert: "cell" }]);
		editor.destroy();
	});

	it("D7: Mod-b at a collapsed caret arms a pending mark once pen.toggleMark misses", () => {
		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [richTextShortcutsExtension()],
		});
		const togglePendingMark = vi.fn(() => true);
		editor.internals.assignSlot(FIELD_EDITOR_SLOT_KEY, {
			inputMode: "richtext",
			isEditing: true,
			togglePendingMark,
		});
		const blockId = editor.firstBlock()!.id;
		editor.apply(
			[{ type: "splice-text", blockId, from: 0, to: 0, insert: "hello" }],
			{ origin: "user" },
		);
		editor.selectText(blockId, 5, 5);
		const dispatched = spyDispatch(editor);

		expect(binding(editor, "Mod-b").handler(editor, {} as KeyboardEvent)).toBe(
			true,
		);
		expect(dispatched).toEqual([toggleMark.name]);
		expect(togglePendingMark).toHaveBeenCalledExactlyOnceWith("bold");
		editor.destroy();
	});

	it("adds a Mod-k provider when onToggleLink is set", () => {
		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [
				richTextShortcutsExtension({
					onToggleLink: () => true,
				}),
			],
		});

		expect(editor.facet(keymapFacet).map((binding) => binding.key)).toEqual([
			"Mod-b",
			"Mod-i",
			"Mod-u",
			"Mod-k",
		]);
		editor.destroy();
	});
});
