import {
	commandHandler,
	defineExtension,
	historyRedo,
	historyUndo,
	keymapFacet,
	selectAll,
	toggleMark,
} from "@input/pen-core";
import { richTextShortcutsExtension } from "@input/pen-shortcuts";
import type { FacetProvider, KeyBinding } from "@input/pen-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleEditorDocumentKeyDown } from "../../utils/documentShortcuts";
import { FieldEditorImpl } from "../fieldEditorImpl";
import { handleFieldEditorKeyDown } from "../keyHandling";
import {
	getYText,
	keyEvent,
	seedParagraphs,
	spyDispatch,
	withPlatform,
} from "./fieldEditorFixtures.testHelpers";

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
});

function shortcutFixture(facets: FacetProvider[], collapsed = false) {
	const { editor, blockIds } = seedParagraphs(["hello"], {
		extensions: [
			richTextShortcutsExtension(),
			defineExtension({ name: "host", facets }),
		],
	});
	const blockId = blockIds[0]!;
	const fieldEditor = new FieldEditorImpl(editor);
	cleanups.push(() => {
		fieldEditor.destroy();
		editor.destroy();
	});
	const range = { start: 0, end: collapsed ? 0 : 1 };
	editor.selectText(blockId, range.start, range.end);
	fieldEditor.activate(blockId);
	const dispatched = spyDispatch(editor);
	const press = (key: string, options: Partial<KeyboardEvent> = {}) =>
		withPlatform("MacIntel", () => {
			const event = keyEvent(key, { metaKey: true, ...options });
			return (
				handleEditorDocumentKeyDown({
					editor,
					event,
					fieldEditor,
					root: { ownerDocument: null } as unknown as HTMLElement,
				}) ||
				handleFieldEditorKeyDown({
					editor,
					event,
					fieldEditor,
					range,
					ytext: getYText(editor, blockId),
				})
			);
		});
	return { editor, press, dispatched };
}

describe("K1 K3: document and field shortcuts share facet order", () => {
	const shortcuts = [
		["a", selectAll],
		["b", toggleMark],
		["z", historyUndo],
		["y", historyRedo],
	] as const;

	it.each(shortcuts)("K1: a host binding wins Mod-%s once", (key) => {
		const handler = vi.fn(() => true);
		const { editor, press, dispatched } = shortcutFixture([
			keymapFacet.of([{ key: `Mod-${key}`, handler }], "highest"),
		]);
		const before = editor.selection;
		expect(press(key)).toBe(true);
		expect(handler).toHaveBeenCalledTimes(1);
		expect(dispatched).toEqual([]);
		expect(editor.selection).toEqual(before);
		expect(editor.firstBlock()?.textDeltas()).toEqual([
			{ insert: "hello" },
		]);
	});

	it.each(shortcuts)(
		"D5: Mod-%s reaches the host command once",
		(key, command) => {
			const handler = vi.fn(() => true);
			const { editor, press, dispatched } = shortcutFixture([
				commandHandler(command, handler, "highest"),
			]);
			const before = editor.selection;
			expect(press(key)).toBe(true);
			expect(handler).toHaveBeenCalledTimes(1);
			expect(dispatched).toEqual([command.name]);
			expect(editor.selection).toEqual(before);
		},
	);

	it("K1: an out-of-context binding and a miss yield to the default before low", () => {
		const wrongContext = vi.fn(() => true);
		const decline = vi.fn(() => false);
		const low = vi.fn(() => true);
		const { editor, press, dispatched } = shortcutFixture([
			keymapFacet.of([{ key: "Mod-a", handler: low }], "low"),
			keymapFacet.of([{ key: "Mod-a", handler: decline }], "high"),
			keymapFacet.of(
				[
					{
						key: "Mod-a",
						context: { collapsed: true },
						handler: wrongContext,
					},
				],
				"highest",
			),
		]);
		expect(press("a")).toBe(true);
		expect(wrongContext).not.toHaveBeenCalled();
		expect(decline).toHaveBeenCalledTimes(1);
		expect(low).not.toHaveBeenCalled();
		expect(dispatched).toEqual([selectAll.name]);
		expect(editor.selection).toMatchObject({ focus: { offset: 5 } });
	});

	it("D7: a declined collapsed mark reaches a lower binding without retrying its command", () => {
		const fallback = vi.fn(() => true);
		// An unattached editor has no field to hold a pending mark.
		const { press, dispatched } = shortcutFixture(
			[keymapFacet.of([{ key: "Mod-b", handler: fallback }], "lowest")],
			true,
		);
		expect(press("b")).toBe(true);
		expect(dispatched).toEqual([toggleMark.name]);
		expect(fallback).toHaveBeenCalledTimes(1);
	});

	it.each(["none", "apply", "selection"] as const)(
		"K1: a host exception after %s cannot lose or duplicate a shortcut",
		(effect) => {
			const { editor, press, dispatched } = shortcutFixture([
				keymapFacet.of(
					[
						{
							key: "Mod-b",
							handler: (current) => {
								const blockId = current.firstBlock()!.id;
								if (effect === "apply") {
									current.apply([
										{
											type: "splice-text",
											blockId,
											from: 0,
											to: 0,
											insert: "X",
										},
									]);
								}
								if (effect === "selection")
									current.selectText(blockId, 2, 2);
								throw new Error("host shortcut failed");
							},
						},
					],
					"highest",
				),
			]);
			const diagnostics: string[] = [];
			editor.on("diagnostic", (event) => diagnostics.push(event.code));
			expect(press("b")).toBe(true);
			expect(diagnostics).toEqual(["PEN_EXT_009"]);
			expect(dispatched).toEqual(
				effect === "none" ? [toggleMark.name] : [],
			);
			expect(editor.firstBlock()!.textContent()).toBe(
				effect === "apply" ? "Xhello" : "hello",
			);
		},
	);

	it("K3: an empty history stack does not dispatch twice or leak to native history", () => {
		const decline = vi.fn(() => false);
		const { press, dispatched } = shortcutFixture([
			keymapFacet.of([{ key: "Shift-Mod-z", handler: decline }], "high"),
		]);
		expect(press("z", { shiftKey: true })).toBe(true);
		expect(decline).toHaveBeenCalledTimes(1);
		expect(dispatched).toEqual([historyRedo.name]);
	});

	it("K4: composition and already-prevented keys bypass both routes", () => {
		const handler = vi.fn(() => true);
		const { press, dispatched } = shortcutFixture([
			keymapFacet.of(
				shortcuts.map(([key]) => ({ key: `Mod-${key}`, handler })),
				"highest",
			),
		]);
		for (const [key] of shortcuts) {
			expect(press(key, { isComposing: true })).toBe(false);
			expect(press(key, { defaultPrevented: true })).toBe(false);
		}
		expect(handler).not.toHaveBeenCalled();
		expect(dispatched).toEqual([]);
	});

	it("K4: Escape can dismiss a host action without cancelling composition", () => {
		const handler = vi.fn<KeyBinding["handler"]>(() => true);
		const { press } = shortcutFixture([
			keymapFacet.of([{ key: "Escape", handler }], "highest"),
		]);
		expect(press("Escape", { metaKey: false, isComposing: true })).toBe(
			true,
		);
		expect(handler).toHaveBeenCalledTimes(1);
		const [, event] = handler.mock.calls[0]!;
		expect(event.defaultPrevented).toBe(false);
	});
});
