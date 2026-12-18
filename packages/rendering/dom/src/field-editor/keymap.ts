import {
	collectEditorKeyBindings,
	historyRedo,
	historyUndo,
	resolveDefaultKeymap,
	resolveDirectedBinding,
	resolveDirectedCommand,
	selectAll,
	type DefaultKeymapBinding,
	type DefaultKeymapContext,
	type KeymapPlatform,
} from "@input/pen-core";
import type { Command, Editor, KeyBinding } from "@input/pen-types";

import {
	activateFieldEditorFromSelection,
	dispatchEditorCommand,
} from "./commandDispatch";
import type { FieldEditorKeyboardController } from "./controller";
import { matchesBindingContext } from "./keyBindingShortcuts";

export type KeymapDirection = "ltr" | "rtl";

export interface KeymapBinding {
	readonly key: string;
	readonly command: Command<unknown>;
}

export interface KeymapEvent {
	readonly key: string;
	readonly altKey?: boolean;
	readonly ctrlKey?: boolean;
	readonly metaKey?: boolean;
	readonly shiftKey?: boolean;
}

export interface ResolveKeymapOptions {
	readonly composing: boolean;
	readonly direction?: KeymapDirection;
}

/**
 * Standalone keymap resolver (K1, K4, M2). Matches bindings in the given
 * order and returns the first command name, or null. Direction remaps the
 * matched command after the key match (M2) so other bindings on that key
 * stay intact. Does not attach listeners or dispatch.
 */
export function resolveKeymap(
	bindings: readonly KeymapBinding[],
	event: KeymapEvent,
	options: ResolveKeymapOptions,
): string | null {
	if (options.composing && event.key !== "Escape") {
		return null;
	}

	for (const binding of bindings) {
		if (matchesKey(binding.key, event)) {
			const command = resolveDirectedCommand(
				binding.command,
				options.direction ?? "ltr",
			);
			return command.name;
		}
	}

	return null;
}

export const historyCommands = [historyUndo, historyRedo];
export const documentCommands = [selectAll, ...historyCommands];

export interface DispatchKeymapEventOptions {
	readonly composing: boolean;
	readonly context?: DefaultKeymapContext;
	readonly fieldEditor?: FieldEditorKeyboardController;
	/** Restrict this listener to a subset of the default catalog. */
	readonly commands?: readonly Command<unknown>[];
	/** Document capture must leave every other key to its field. */
	readonly requireDefault?: boolean;
}

/**
 * K1, K3: every surface tries one ordered sequence. A contributed handler
 * owns its effects. Only a catalog command needs us to project its selection.
 */
export function dispatchKeymapEvent(
	editor: Editor,
	event: KeyboardEvent,
	options: DispatchKeymapEventOptions,
): boolean {
	if (event.defaultPrevented) return false;
	if (options.composing && event.key !== "Escape") return false;

	const defaults = matchingDefaults(event, options);
	if (!defaults) return false;

	let attempted: Set<string> | undefined;
	for (const binding of collectEditorKeyBindings(editor, defaults)) {
		if (!("handler" in binding)) {
			if (
				runDefaultBinding(
					editor,
					binding,
					options.fieldEditor,
					attempted,
				)
			)
				return true;
			continue;
		}
		const result = runContributedBinding(editor, event, binding);
		if (result === "handled") return true;
		// A shortcut may delegate to a command and then try a local
		// fallback. Other handlers still run if both declined.
		if (result === "declined" && binding.command) {
			(attempted ??= new Set()).add(binding.command.name);
		}
	}

	// An exhausted history stack must not let native undo rewrite the DOM
	// or send the same shortcut through the focused field a second time.
	return defaults.some(({ command }) => historyCommands.includes(command));
}

function runContributedBinding(
	editor: Editor,
	event: KeyboardEvent,
	binding: KeyBinding,
): "handled" | "declined" | "skipped" {
	if (
		!matchesKey(binding.key, event) ||
		!matchesBindingContext(editor, binding.context)
	) {
		return "skipped";
	}
	const before = editor.lastChangeSummary;
	const selection = editor.selection;
	try {
		return binding.handler(editor, event) ? "handled" : "declined";
	} catch (error) {
		editor.internals.emit("diagnostic", {
			code: "PEN_EXT_009",
			level: "error",
			source: "extension",
			message: "A keymap handler threw.",
			remediation: "Check the handler for the reported key binding.",
			binding: binding.key,
			error,
		});
		// A fallback must not repeat a shortcut that already took effect.
		return event.defaultPrevented ||
			before !== editor.lastChangeSummary ||
			selection !== editor.selection
			? "handled"
			: "skipped";
	}
}

function runDefaultBinding(
	editor: Editor,
	binding: DefaultKeymapBinding,
	fieldEditor: FieldEditorKeyboardController | undefined,
	attempted: ReadonlySet<string> | undefined,
): boolean {
	const { command, param } = resolveDirectedBinding(editor, binding);
	if (attempted?.has(command.name)) return false;
	const argument =
		command === selectAll ? fieldEditor?.selectAllBehavior : param;
	if (!dispatchEditorCommand(editor, command, argument, { fromKeymap: true }))
		return false;
	if (fieldEditor && !historyCommands.includes(command)) {
		activateFieldEditorFromSelection(editor, fieldEditor);
	}
	return true;
}

/** A null result keeps the event out of this listener, including contributed bindings. */
function matchingDefaults(
	event: KeyboardEvent,
	{ commands, context = "text", requireDefault }: DispatchKeymapEventOptions,
): readonly DefaultKeymapBinding[] | null {
	if (requireDefault && !event.ctrlKey && !event.metaKey) return null;
	if (commands?.length === 0) return requireDefault ? null : [];
	const matches = defaultKeymapFor(detectKeymapPlatform()).filter(
		(binding) =>
			(!commands || commands.includes(binding.command)) &&
			matchesKeymapBindingContext(binding.context, context) &&
			matchesKey(binding.key, event),
	);
	return requireDefault && !matches.length ? null : matches;
}

function matchesKeymapBindingContext(
	bindingContext: DefaultKeymapContext | undefined,
	current: DefaultKeymapContext,
): boolean {
	if (!bindingContext || bindingContext === "any") {
		return true;
	}
	return bindingContext === current;
}

/**
 * The resolved default keymap, kept for the platform it was resolved for:
 * `resolveDefaultKeymap` builds a fresh list, and `keydown` asks on every
 * keystroke. One entry, replaced when the platform reads differently.
 */
let resolvedDefaultKeymap: {
	readonly platform: KeymapPlatform;
	readonly bindings: ReturnType<typeof resolveDefaultKeymap>;
} | null = null;

function defaultKeymapFor(
	platform: KeymapPlatform,
): ReturnType<typeof resolveDefaultKeymap> {
	if (resolvedDefaultKeymap?.platform !== platform) {
		// A document shortcut accepts Ctrl and Meta, including when a
		// collapsed selection routes that shortcut to the field (HOST9).
		const alternate = platform === "macos" ? "linux" : "macos";
		const aliases = resolveDefaultKeymap(alternate).filter(({ command }) =>
			documentCommands.includes(command),
		);
		resolvedDefaultKeymap = {
			platform,
			bindings: [...resolveDefaultKeymap(platform), ...aliases],
		};
	}
	return resolvedDefaultKeymap.bindings;
}

function detectKeymapPlatform(): KeymapPlatform {
	if (typeof navigator === "undefined") {
		return "linux";
	}
	const platform = navigator.platform ?? "";
	if (/Mac|iPhone|iPad/.test(platform)) {
		return "macos";
	}
	if (/Win/.test(platform)) {
		return "windows";
	}
	return "linux";
}

/** Matches a `mod-shift-z` style key pattern; `mod` is Cmd on Apple platforms, Ctrl elsewhere. */
export function matchesKey(pattern: string, event: KeymapEvent): boolean {
	const parts = pattern.split("-");
	const key = parts.pop()?.toLowerCase() ?? "";
	// Comparing the key first rejects nearly every binding for a typed
	// character before the modifiers are folded and checked (K1: same
	// result, the modifiers are checked when the key matches).
	if (event.key.toLowerCase() !== key) {
		return false;
	}
	const modifiers = pattern.split("-").map((part) => part.toLowerCase());
	modifiers.pop();

	const needsCtrl = modifiers.includes("ctrl");
	const needsMeta = modifiers.includes("meta");
	const needsMod = modifiers.includes("mod");
	const needsShift = modifiers.includes("shift");
	const needsAlt = modifiers.includes("alt");

	const isMac =
		typeof navigator !== "undefined" &&
		/Mac|iPhone|iPad/.test(navigator.platform ?? "");

	const allowCtrl = needsCtrl || (needsMod && !isMac);
	const allowMeta = needsMeta || (needsMod && isMac);
	const ctrlKey = event.ctrlKey === true;
	const metaKey = event.metaKey === true;
	const shiftKey = event.shiftKey === true;
	const altKey = event.altKey === true;

	const modMatch = needsMod ? (isMac ? metaKey : ctrlKey) : true;
	const ctrlMatch = allowCtrl ? ctrlKey : !ctrlKey;
	const metaMatch = allowMeta ? metaKey : !metaKey;
	const shiftMatch = needsShift ? shiftKey : !shiftKey;
	const altMatch = needsAlt ? altKey : !altKey;

	return modMatch && ctrlMatch && metaMatch && shiftMatch && altMatch;
}
