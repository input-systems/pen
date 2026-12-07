import {
	deltaStreamExtension,
	smoothStreamExtension,
} from "@input/pen-ai/stream";
import type {
	DeltaStreamOptions,
	SmoothStreamOptions,
} from "@input/pen-ai/stream";
import {
	createEditor as createBareEditor,
	createHeadlessEditor as createBareHeadlessEditor,
	textStreamExtension,
} from "@input/pen-core";
import { toolsExtension } from "@input/pen-tools";
import { createDefaultSchema } from "@input/pen-schema";
import {
	richTextShortcutsExtension,
	type RichTextShortcutsOptions,
} from "@input/pen-shortcuts";
import type {
	CreateEditorOptions,
	Editor,
	EditorPreset,
	Extension,
} from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { htmlClipboardExtension } from "./htmlClipboard";

/** The editor contract types the starter constructors accept and return. */
export type { CreateEditorOptions, Editor } from "@input/pen-types";

/**
 * Core's `createEditor` with batteries: an omitted `preset` defaults to
 * {@link defaultPreset}. Explicit `preset`, `schema`, and `extensions` pass
 * through unchanged; for a bare editor use `@input/pen-core` directly.
 */
export function createEditor(options: CreateEditorOptions = {}): Editor {
	return createBareEditor({
		...options,
		preset: options.preset ?? defaultPreset(),
	});
}

/**
 * Core's `createHeadlessEditor` with the same batteries default, so a server,
 * worker, or test editor behaves like the rendered one.
 */
export function createHeadlessEditor(
	options: CreateEditorOptions = {},
): Editor {
	return createBareHeadlessEditor({
		...options,
		preset: options.preset ?? defaultPreset(),
	});
}

/** Switches for the editing extensions {@link defaultPreset} assembles. Each defaults on unless set to `false`. */
export interface DefaultPresetOptions {
	/**
	 * @deprecated The document tools moved to {@link aiPreset}; `defaultPreset()`
	 * no longer installs them. `false` is still accepted and changes nothing.
	 */
	tools?: false;
	/**
	 * @deprecated The delta stream moved to {@link aiPreset}; `defaultPreset()`
	 * no longer installs it. `false` is still accepted and changes nothing.
	 */
	deltaStream?: false;
	undo?: boolean;
	shortcuts?: boolean | RichTextShortcutsOptions;
	htmlClipboard?: boolean;
}

/** Switches for {@link aiPreset}: the editing switches plus the AI batteries. `tools` and `deltaStream` default on; `smoothStream` is opt-in. */
export interface AiPresetOptions
	extends Omit<DefaultPresetOptions, "tools" | "deltaStream"> {
	tools?: boolean;
	deltaStream?: boolean | DeltaStreamOptions;
	/** Opt-in paced paint of streamed text. Default off. */
	smoothStream?: boolean | SmoothStreamOptions;
}

/**
 * The editing preset: the default schema plus undo, rich-text shortcuts, and
 * HTML clipboard. It imports no AI module, so a bundle that does not use
 * {@link aiPreset} does not ship the document tools, the delta stream, or the
 * text stream behind `editor.openTextStream` (add `textStreamExtension()` from
 * `@input/pen-core` to stream without the AI batteries).
 */
export function defaultPreset(
	options: DefaultPresetOptions = {},
): EditorPreset {
	return {
		resolve() {
			return {
				schema: createDefaultSchema(),
				extensions: editingExtensions(options),
			};
		},
	};
}

/**
 * {@link defaultPreset} plus Pen's agent batteries: the text stream behind
 * `editor.openTextStream`, document tools (`@input/pen-tools`), and the delta
 * stream (`@input/pen-ai/stream`) that `aiExtension()` and streaming preview
 * depend on.
 */
export function aiPreset(options: AiPresetOptions = {}): EditorPreset {
	return {
		resolve() {
			const extensions: Extension[] = [textStreamExtension()];

			if (options.tools !== false) {
				extensions.push(toolsExtension());
			}

			if (options.deltaStream !== false) {
				extensions.push(
					deltaStreamExtension(
						resolveDeltaStreamOptions(options.deltaStream),
					),
				);
			}

			if (options.smoothStream) {
				extensions.push(
					smoothStreamExtension(
						resolveSmoothStreamOptions(options.smoothStream),
					),
				);
			}

			extensions.push(...editingExtensions(options));

			return {
				schema: createDefaultSchema(),
				extensions,
			};
		},
	};
}

function editingExtensions(
	options: Pick<DefaultPresetOptions, "undo" | "shortcuts" | "htmlClipboard">,
): Extension[] {
	const extensions: Extension[] = [];

	if (options.undo !== false) {
		extensions.push(undoExtension());
	}

	const shortcutsOptions = resolveShortcutsOptions(options.shortcuts);
	if (shortcutsOptions) {
		extensions.push(richTextShortcutsExtension(shortcutsOptions));
	}

	if (options.htmlClipboard !== false) {
		extensions.push(htmlClipboardExtension());
	}

	return extensions;
}

function resolveDeltaStreamOptions(
	deltaStream: AiPresetOptions["deltaStream"],
): DeltaStreamOptions | undefined {
	if (deltaStream === false || deltaStream == null || deltaStream === true) {
		return undefined;
	}

	return deltaStream;
}

function resolveSmoothStreamOptions(
	smoothStream: AiPresetOptions["smoothStream"],
): SmoothStreamOptions | undefined {
	if (
		smoothStream === false ||
		smoothStream == null ||
		smoothStream === true
	) {
		return undefined;
	}

	return smoothStream;
}

function resolveShortcutsOptions(
	shortcuts: DefaultPresetOptions["shortcuts"],
): RichTextShortcutsOptions | null {
	if (shortcuts === false) {
		return null;
	}

	if (shortcuts === true || shortcuts == null) {
		return {};
	}

	return shortcuts;
}
