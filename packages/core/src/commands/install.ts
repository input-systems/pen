import type { Editor, SelectionOrigin, SelectionState } from "@input/pen-types";

import {
	commandRegistryFacet,
	createCommandRegistry,
	type CommandRegistry,
} from "./registry";

export function applyCommandSelection(
	editor: Editor,
	selection: SelectionState,
	origin: SelectionOrigin = "programmatic",
): void {
	editor.setSelection(selection, { origin });
}

export function editorCommandProvider(editor: Editor) {
	const registry = createCommandRegistry({
		editor,
		apply: (ops, options) => {
			editor.apply(ops, options);
		},
		setSelection: (selection, origin) => {
			applyCommandSelection(editor, selection, origin);
		},
	});
	return commandRegistryFacet.of(registry, "highest");
}

export function getCommandRegistry(
	editor: Editor,
): CommandRegistry | undefined {
	return editor.facet?.(commandRegistryFacet);
}
