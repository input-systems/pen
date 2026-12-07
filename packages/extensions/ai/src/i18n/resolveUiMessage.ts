import { resolveEditorMessageWithFallback } from "@input/pen-core";
import {
	UI_MESSAGE_CATALOG,
	type Editor,
	type MessageArgs,
	type MessageKey,
} from "@input/pen-types";

/**
 * LOC1: resolves a message through `messagesFacet`, falling back to
 * `UI_MESSAGE_CATALOG`, the English defaults of the UI keys this package
 * renders. Core's catalog carries only the core keys, so a bundle without
 * this package's UI does not carry these strings.
 */
export function resolveUiMessage<K extends MessageKey>(
	editor: Editor,
	key: K,
	...args: MessageArgs<K>
): string {
	return resolveEditorMessageWithFallback(
		editor,
		UI_MESSAGE_CATALOG,
		key,
		...args,
	);
}
