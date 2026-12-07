import type { openEditorTextStream } from "../editor/openTextStream";
import { defineFacet } from "./defineFacet";

export function singleController<T>(name: string) {
	return defineFacet<T, T | null>({
		name,
		combine: (inputs) => inputs[0] ?? null,
	});
}

export const fieldEditorHostFacet = /* @__PURE__ */ singleController<unknown>(
	"pen.fieldEditorHost",
);
export const inputRulesEngineFacet = /* @__PURE__ */ singleController<unknown>(
	"pen.inputRulesEngine",
);
export const undoRestoreControllerFacet =
	/* @__PURE__ */ singleController<unknown>("undo.restoreController");
export const undoMetadataControllerFacet =
	/* @__PURE__ */ singleController<unknown>("undo.metadataController");
export const undoManagerFacet =
	/* @__PURE__ */ singleController<unknown>("undo.manager");
export const aiInlineCompletionFacet =
	/* @__PURE__ */ singleController<unknown>("ai.inlineCompletion");
export const aiControllerFacet =
	/* @__PURE__ */ singleController<unknown>("ai.controller");
export const aiInlineHistoryFacet =
	/* @__PURE__ */ singleController<unknown>("ai.inlineHistory");
export const aiReviewControllerFacet =
	/* @__PURE__ */ singleController<unknown>("ai.reviewController");
export const aiAutocompleteControllerFacet =
	/* @__PURE__ */ singleController<unknown>("ai.autocompleteController");
export const aiSuggestionsControllerFacet =
	/* @__PURE__ */ singleController<unknown>("ai.suggestionsController");
export const searchControllerFacet =
	/* @__PURE__ */ singleController<unknown>("search.controller");
export const multiplayerControllerFacet =
	/* @__PURE__ */ singleController<unknown>("multiplayer.controller");
export const snapshotsControllerFacet =
	/* @__PURE__ */ singleController<unknown>("history.controller");
export const assetProviderFacet =
	/* @__PURE__ */ singleController<unknown>("pen.assetProvider");
export const toolRuntimeFacet =
	/* @__PURE__ */ singleController<unknown>("tools.toolRuntime");
export const announcerFacet =
	/* @__PURE__ */ singleController<unknown>("pen.announcer");
export const streamingTargetFacet =
	/* @__PURE__ */ singleController<unknown>("deltaStream.target");
/** Facet that publishes the smooth-stream controller, or null when the extension is not installed. */
export const smoothStreamControllerFacet =
	/* @__PURE__ */ singleController<unknown>("ai.smoothStream");
/** Facet that publishes the writer behind `editor.openTextStream`; `textStreamExtension()` provides it. Internal to core. */
export const textStreamFacet =
	/* @__PURE__ */ singleController<typeof openEditorTextStream>(
		"pen.textStream",
	);
