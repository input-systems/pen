import type { Extension } from "@input/pen-types";

import { textStreamFacet } from "../facets/controllerFacets";
import { defineExtension } from "../schema/defineExtension";
import { openEditorTextStream } from "./openTextStream";

/**
 * Installs the streaming writer behind `editor.openTextStream` (ST1–ST9,
 * `spec/rules/pipeline.md`). Without it, `openTextStream` emits a
 * `text-stream-unavailable` diagnostic and returns a writer that drops every
 * write, so editors that never stream do not ship the writer. `aiPreset()`
 * and `deltaStreamExtension()` include it.
 */
export function textStreamExtension(): Extension {
	return defineExtension({
		name: "text-stream",
		facets: [textStreamFacet.of(openEditorTextStream)],
	});
}
