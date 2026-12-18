import { localeFacet } from "@input/pen-core";
import type { Editor } from "@input/pen-types";

const DEFAULT_TOOLS_LOCALE = "en";

export function resolveEditorLocale(editor: Editor): string {
	const locale = editor.facet(localeFacet);
	return typeof locale === "string" && locale.length > 0
		? locale
		: DEFAULT_TOOLS_LOCALE;
}
