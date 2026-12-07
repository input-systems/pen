import {
	resolveDefaultKeymap,
	resolveDirectedBinding,
	resolveDirectedCommand,
	type DefaultKeymapContext,
	type KeymapPlatform,
} from "@input/pen-core";
import type { Command, Editor } from "@input/pen-types";

import { dispatchEditorCommand } from "./commandDispatch";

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

export interface DispatchKeymapEventOptions {
	readonly composing: boolean;
	readonly context?: DefaultKeymapContext;
}

/**
 * K1 live dispatch: resolve the default keymap, try each matching binding
 * until one handler succeeds, and remap the command for rtl after the key
 * match (M2). Does not attach listeners.
 */
export function dispatchKeymapEvent(
	editor: Editor,
	event: KeymapEvent,
	options: DispatchKeymapEventOptions,
): boolean {
	if (options.composing && event.key !== "Escape") {
		return false;
	}

	const context = options.context ?? "text";
	for (const binding of defaultKeymapFor(detectKeymapPlatform())) {
		if (!matchesKey(binding.key, event)) {
			continue;
		}
		if (!matchesKeymapBindingContext(binding.context, context)) {
			continue;
		}
		const directed = resolveDirectedBinding(editor, binding);
		if (
			dispatchEditorCommand(
				editor,
				directed.command,
				directed.param as never,
				{ origin: "user", fromKeymap: true },
			)
		) {
			return true;
		}
	}

	return false;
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
		resolvedDefaultKeymap = {
			platform,
			bindings: resolveDefaultKeymap(platform),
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
