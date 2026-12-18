import {
	collectEditorKeyBindings,
	createEditor,
	defineExtension,
	getCommandRegistry,
	historyRedo,
	historyUndo,
	keyBindingPriorityToPrecedence,
	keymapFacet,
	resolveDefaultKeymap,
} from "@input/pen-core";
import { deltaStreamExtension } from "../stream";
import { toolsExtension } from "@input/pen-tools";
import { defaultSchema } from "@input/pen-schema";
import type { Editor, KeyBinding } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { describe, expect, it } from "vitest";
import { aiExtension, getAIController } from "../index";
import { createSingleDeltaEditor } from "./extension.testUtils";

const AI_INLINE_SHORTCUTS = [
	{
		key: "Mod-z",
		description: "pen.ai.shortcut.undoInline",
	},
	{
		key: "Mod-Shift-z",
		description: "pen.ai.shortcut.redoInline",
	},
	{
		key: "Ctrl-y",
		description: "pen.ai.shortcut.redoInline",
	},
] as const;

/** The macOS keys pen-dom matches for each shortcut: contributed, then catalog. */
const MAC_HISTORY_SHORTCUTS = {
	undo: { key: "Mod-z", catalogKey: "Meta-z" },
	redo: { key: "Mod-Shift-z", catalogKey: "Shift-Meta-z" },
} as const;

const HISTORY_CATALOG = resolveDefaultKeymap("macos").filter(
	(binding) =>
		binding.command === historyUndo || binding.command === historyRedo,
);

function collectBindings(editor: Editor): readonly KeyBinding[] {
	return collectEditorKeyBindings(editor);
}

function createAIEditor(extra: ReturnType<typeof defineExtension>[] = []) {
	const extension = aiExtension();
	const editor = createEditor({
		schema: defaultSchema,
		extensions: [
			...extra,
			undoExtension(),
			deltaStreamExtension(),
			toolsExtension(),
			extension,
		],
	});
	return { editor, extension };
}

function aiShortcutBindings(bindings: readonly KeyBinding[]): KeyBinding[] {
	return bindings.filter((binding) =>
		AI_INLINE_SHORTCUTS.some(
			(shortcut) =>
				shortcut.key === binding.key &&
				shortcut.description === binding.description,
		),
	);
}

/**
 * K1 the way pen-dom's `dispatchKeymapEvent` runs a key, which this package
 * cannot import: contributed bindings and the catalog bindings matching the
 * key, in `collectEditorKeyBindings` order, until one succeeds. Returns the
 * description of the contributed binding or the name of the catalog command
 * that handled it.
 */
function pressMacShortcut(
	editor: Editor,
	shortcut: keyof typeof MAC_HISTORY_SHORTCUTS,
): string | null {
	const { key, catalogKey } = MAC_HISTORY_SHORTCUTS[shortcut];
	const catalog = HISTORY_CATALOG.filter(
		(binding) => binding.key === catalogKey,
	);
	for (const binding of collectEditorKeyBindings(editor, catalog)) {
		if (!("handler" in binding)) {
			const handled = getCommandRegistry(editor)?.dispatch(
				binding.command,
				binding.param,
				{ origin: "user", fromKeymap: true },
			);
			if (handled) return binding.command.name;
			continue;
		}
		if (binding.key === key && binding.handler(editor, {} as KeyboardEvent))
			return binding.description ?? binding.key;
	}
	return null;
}

function setUpSelection(editor: Editor): string {
	const blockId = editor.firstBlock()!.id;
	editor.apply(
		[
			{
				type: "splice-text",
				blockId,
				from: 0,
				to: 0,
				insert: "Hello world",
			},
		],
		{ origin: "system" },
	);
	editor.selectTextRange({ blockId, offset: 6 }, { blockId, offset: 11 });
	return blockId;
}

describe("ai keymap channel", () => {
	it("declares inline-history shortcuts on keymapFacet, not Extension.keyBindings", () => {
		const { editor, extension } = createAIEditor();
		const lifted = aiShortcutBindings(editor.facet(keymapFacet));

		expect("keyBindings" in extension).toBe(false);
		expect(lifted).toHaveLength(3);
		expect(
			lifted.map((binding) => ({
				key: binding.key,
				description: binding.description,
			})),
		).toEqual([...AI_INLINE_SHORTCUTS]);
		for (const binding of lifted) {
			expect(collectBindings(editor)).toContain(binding);
		}
		editor.destroy();
	});

	it("K1: registers inline-history shortcuts at default precedence", () => {
		const { editor } = createAIEditor();
		const lifted = aiShortcutBindings(editor.facet(keymapFacet));

		expect(lifted).toHaveLength(3);
		for (const binding of lifted) {
			expect(
				keyBindingPriorityToPrecedence(binding.priority ?? 300),
			).toBe("default");
		}
		editor.destroy();
	});

	it("K1: orders inline-history shortcuts before the platform history catalog", () => {
		const { editor } = createAIEditor();
		const bindings = collectEditorKeyBindings(editor, HISTORY_CATALOG);
		const firstCatalog = bindings.findIndex(
			(binding) => !("handler" in binding),
		);
		const lifted = aiShortcutBindings(
			bindings.filter(
				(binding): binding is KeyBinding => "handler" in binding,
			),
		);

		expect(firstCatalog).toBeGreaterThanOrEqual(0);
		expect(lifted).toHaveLength(3);
		for (const binding of lifted) {
			expect(bindings.indexOf(binding)).toBeLessThan(firstCatalog);
		}
		editor.destroy();
	});

	it("orders AI inline-history bindings before a native lowest-precedence keymapFacet.of()", () => {
		const nativeBinding: KeyBinding = {
			key: "Mod-k",
			handler: () => false,
		};
		const native = defineExtension({
			name: "native-keymap",
			facets: [keymapFacet.of([nativeBinding], "lowest")],
		});
		const { editor } = createAIEditor([native]);
		const keys = editor.facet(keymapFacet);
		const lastAI = aiShortcutBindings(keys).at(-1);

		expect(lastAI).toBeTruthy();
		expect(keys.indexOf(nativeBinding)).toBeGreaterThanOrEqual(0);
		expect(keys.indexOf(lastAI!)).toBeLessThan(keys.indexOf(nativeBinding));
		editor.destroy();
	});
});

describe("ai keymap channel: K1 dispatch", () => {
	it("K1: Cmd-Z steps back through suspended inline turns before history.undo", async () => {
		const editor = createSingleDeltaEditor("planet");
		setUpSelection(editor);
		const controller = getAIController(editor)!;
		const session = controller.openContextualPrompt({
			surface: "inline-edit",
			target: "selection",
		});
		expect(session).not.toBeNull();
		await controller.runSessionPrompt(session!.id, "First rewrite");
		controller.suspendInlineSession(session!.id);
		await controller.runSessionPrompt(session!.id, "Second rewrite");
		controller.suspendInlineSession(session!.id);
		// The catalog's history.undo would run if it came first.
		expect(editor.undoManager.canUndo()).toBe(true);

		expect(pressMacShortcut(editor, "undo")).toBe(
			"pen.ai.shortcut.undoInline",
		);
		const restored = controller.getState().sessions[0];
		expect(
			restored?.turns.map((turn) => `${turn.status}:${turn.prompt}`),
		).toEqual(["review:First rewrite"]);
		expect(restored?.status).not.toBe("streaming");
		expect(restored?.contextualPrompt?.composer).toMatchObject({
			isOpen: true,
			isSubmitting: false,
			draftPrompt: "Second rewrite",
		});

		expect(pressMacShortcut(editor, "redo")).toBe(
			"pen.ai.shortcut.redoInline",
		);
		expect(
			controller.getState().sessions[0]?.turns.map((turn) => turn.prompt),
		).toEqual(["First rewrite", "Second rewrite"]);
		editor.destroy();
	});

	it("K1: Cmd-Z falls through to history.undo when inline history has nothing to step", () => {
		const { editor } = createAIEditor();
		const blockId = editor.firstBlock()!.id;
		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: "Hello",
				},
			],
			{ origin: "user" },
		);
		expect(editor.getBlock(blockId)?.textContent()).toBe("Hello");

		expect(pressMacShortcut(editor, "undo")).toBe(historyUndo.name);
		expect(editor.getBlock(blockId)?.textContent()).toBe("");

		expect(pressMacShortcut(editor, "redo")).toBe(historyRedo.name);
		expect(editor.getBlock(blockId)?.textContent()).toBe("Hello");
		editor.destroy();
	});
});
