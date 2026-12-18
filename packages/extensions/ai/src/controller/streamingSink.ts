import { deriveContentMoves, repairAnchor } from "@input/pen-core";
import type { Anchor, Point, DocumentRange, Editor } from "@input/pen-types";
import type { AIContentFormat, AIMutationMode } from "../runtime/contracts";
import { resolveCommonSelectionMarks, type GenerationTarget } from "../helpers";
import { buildMutationReceipt } from "../runtime/mutationReceipt";
import type { AIMutationReceipt, AISurface } from "../types";
import type { AIControllerImpl } from "./aiController";
import type { GenerationExecutionState } from "./generationExecutionState";
import {
	editDocumentReviewPreviewInput,
	type EditDocumentReviewPreviewSource,
	markdownReviewPreviewInput,
	selectionReviewPreviewInput,
} from "./streamingPreviewInput";

const SELECTION_CHANGED_BEFORE_REWRITE =
	"The selected content changed before the rewrite started.";

/**
 * Where a generation's arriving text goes, and what close does with it.
 * Resolved once; delta application and finalize both switch on `kind`.
 *
 * - `direct-write` / `suggestion-splice`: already in the document.
 * - `review-preview`: paint while streaming, then commit (or clear) on close.
 * - `buffered-commit`: hold text, commit on close, no preview.
 * - `none`: text is talk (tool channel) or otherwise must not become a mutation.
 */
export type GenerationStreamingSink =
	| { kind: "direct-write" }
	| { kind: "suggestion-splice" }
	| {
			kind: "review-preview";
			format: "markdown";
			source: "markdown-block";
			blockId: string;
			offset: number;
			replaceTargetBlock: boolean;
			replaceBlockIds?: readonly string[];
	  }
	| {
			kind: "review-preview";
			format: "plain" | "markdown";
			source: "selection";
	  }
	| { kind: "buffered-commit" }
	| { kind: "none" };

export function resolveGenerationStreamingSink(input: {
	target: GenerationTarget;
	shouldStreamDirectly: boolean;
	contentFormat: AIContentFormat;
	mutationMode: AIMutationMode;
	editsArriveAsToolCalls: boolean;
	surface: AISurface | undefined;
	selectionRange: Pick<DocumentRange, "start" | "end"> | null;
	replaceTargetBlock?: boolean;
	replaceBlockIds?: readonly string[];
}): GenerationStreamingSink {
	if (input.editsArriveAsToolCalls) {
		return { kind: "none" };
	}

	if (input.target.type === "block" && input.shouldStreamDirectly) {
		return { kind: "direct-write" };
	}

	const suggestedText =
		input.mutationMode === "streaming-suggestions" &&
		input.contentFormat === "text";
	if (
		suggestedText &&
		(input.target.type === "block" ||
			(input.selectionRange &&
				input.selectionRange.start.blockId ===
					input.selectionRange.end.blockId))
	) {
		return { kind: "suggestion-splice" };
	}
	if (
		input.mutationMode === "streaming-suggestions" &&
		input.contentFormat === "markdown" &&
		input.target.type === "block" &&
		input.surface === "bottom-chat"
	) {
		return {
			kind: "review-preview",
			format: "markdown",
			source: "markdown-block",
			blockId: input.target.blockId,
			offset: input.target.offset,
			replaceTargetBlock: input.replaceTargetBlock === true,
			replaceBlockIds: input.replaceBlockIds,
		};
	}
	if (input.target.type === "selection" && input.selectionRange) {
		return {
			kind: "review-preview",
			format: input.contentFormat === "markdown" ? "markdown" : "plain",
			source: "selection",
		};
	}
	if (input.target.type === "block") {
		return { kind: "buffered-commit" };
	}
	return { kind: "none" };
}

/**
 * RS3: on a text lane the reply is the edit, so a `none` sink there means the
 * selection could not be tracked. The run stops with this invalid receipt
 * before the model is called, rather than dropping its reply as a noop.
 */
export function lostRewriteTargetReceipt(
	state: Pick<GenerationExecutionState, "route" | "streamingSink">,
): AIMutationReceipt | null {
	if (
		state.route.editsArriveAsToolCalls ||
		state.streamingSink.kind !== "none"
	) {
		return null;
	}
	return buildMutationReceipt({
		status: "invalid",
		issues: [SELECTION_CHANGED_BEFORE_REWRITE],
	});
}

export function applyGenerationStreamingDelta(
	controller: AIControllerImpl,
	state: GenerationExecutionState,
	nextDelta: string,
): void {
	const sink = state.streamingSink;
	switch (sink.kind) {
		case "direct-write":
			if (state.target.type === "block") {
				state.streamingTarget?.appendDelta(nextDelta);
			}
			return;
		case "suggestion-splice":
			applySuggestionSplice(controller, state, nextDelta);
			return;
		case "review-preview":
			applyReviewPreviewDelta(controller, state, sink);
			return;
		case "buffered-commit":
		case "none":
			return;
		default: {
			const exhaustive: never = sink;
			return exhaustive;
		}
	}
}

/**
 * ST2: the durable position of a streaming suggestion rewrite. The write head
 * is an anchor rather than an offset plus a running length, so a collaborator
 * editing the same block while the model streams moves it instead of leaving
 * every later delta spliced into the wrong place.
 */
export interface SuggestionSpliceHead {
	writeHead: Anchor;
	marks?: Record<string, unknown>;
	release(): void;
}

export function createSuggestionSpliceHead(
	editor: Editor,
	at: Point,
	marks?: Record<string, unknown>,
): SuggestionSpliceHead | null {
	const writeHead = editor.anchors.create(at, 1);
	if (!writeHead) return null;
	const head: SuggestionSpliceHead = {
		writeHead,
		marks,
		release: editor.on("commit", (event) => {
			const moves = deriveContentMoves(
				event.summary,
				event.origin.intent,
			);
			head.writeHead = repairAnchor(editor, head.writeHead, moves);
			// AN14 measures the next split against the most recent resolution.
			editor.anchors.resolve(head.writeHead);
		}),
	};
	return head;
}

function applySuggestionSplice(
	controller: AIControllerImpl,
	state: GenerationExecutionState,
	nextDelta: string,
): void {
	if (!nextDelta || state.currentMutationReceipt?.status === "invalid")
		return;
	const editor = controller._editor;
	let head = state.suggestionSpliceHead;
	let from: number | undefined;
	if (!head && state.target.type === "selection") {
		// Inward-facing range anchors keep concurrent typing at either edge.
		// Only the first delta can replace text. Subsequent deltas follow the
		// insertion head, including through a collaborator's block split.
		const selection = state.selectionRange?.unchangedSelection();
		if (
			!selection ||
			selection.anchor.blockId !== selection.focus.blockId
		) {
			state.currentMutationReceipt = buildMutationReceipt({
				status: "invalid",
				issues: [SELECTION_CHANGED_BEFORE_REWRITE],
			});
			return;
		}
		from = selection.anchor.offset;
		head = createSuggestionSpliceHead(
			editor,
			selection.focus,
			resolveCommonSelectionMarks(editor, selection),
		);
		state.suggestionSpliceHead = head;
		state.selectionRange?.release();
		state.selectionRange = null;
	}
	const to = head && editor.anchors.resolve(head.writeHead);
	if (!head || !to) {
		const message =
			"The write position could not be resolved. Stopped the streamed suggestion.";
		state.currentMutationReceipt = buildMutationReceipt({
			status: "invalid",
			issues: [message],
		});
		reportSpliceDegraded(controller, message);
		return;
	}
	const before = editor.lastChangeSummary;
	controller._suggestedOperationRunner.apply(
		[
			{
				type: "splice-text",
				blockId: to.blockId,
				from: from ?? to.offset,
				to: to.offset,
				insert: nextDelta,
				...(head.marks ? { marks: head.marks } : {}),
			},
		],
		state.context?.sessionId,
		{ undoGroupId: state.seedGeneration.undoGroupId },
	);
	if (editor.lastChangeSummary === before) {
		state.currentMutationReceipt = buildMutationReceipt({
			status: "invalid",
			issues: ["The editor declined the streamed suggestion."],
		});
	}
}

/**
 * RS3: a rewrite that lands something other than what it proposed is reported
 * rather than left for the user to spot.
 */
function reportSpliceDegraded(
	controller: AIControllerImpl,
	message: string,
): void {
	controller._editor.internals.emit("diagnostic", {
		level: "warn",
		source: "ai",
		code: "AI_SUGGESTION_SPLICE_DEGRADED",
		message,
	});
}

function applyReviewPreviewDelta(
	controller: AIControllerImpl,
	state: GenerationExecutionState,
	sink: Extract<GenerationStreamingSink, { kind: "review-preview" }>,
): void {
	const active = controller._state.activeGeneration;
	if (!active) {
		return;
	}
	const sessionId = active.sessionId ?? active.id;
	if (sink.source === "markdown-block") {
		controller.setStreamingReviewPreview(
			markdownReviewPreviewInput(controller._editor, {
				sessionId,
				turnId: active.turnId,
				blockId: sink.blockId,
				offset: sink.offset,
				replaceTargetBlock: sink.replaceTargetBlock,
				replaceBlockIds: sink.replaceBlockIds,
				text: state.currentText,
			}),
		);
		return;
	}
	const range = state.selectionRange?.resolve();
	if (!range) return;
	const preview = selectionReviewPreviewInput(controller._editor, {
		sessionId,
		turnId: active.turnId,
		range,
		text: state.currentText,
		format: sink.format,
	});
	if (preview) {
		controller.setStreamingReviewPreview(preview);
	}
}

/**
 * Paints one `edit_document` operation's preview. An operation that changes
 * no text maps to nothing, and then its own preview is withdrawn — an empty
 * text for that operation index clears it and leaves the call's other
 * operations on screen (RS6).
 */
export function applyEditDocumentPreview(
	controller: AIControllerImpl,
	preview: Omit<EditDocumentReviewPreviewSource, "sessionId" | "turnId">,
	activeGeneration: NonNullable<
		AIControllerImpl["_state"]["activeGeneration"]
	>,
): void {
	const sessionId = activeGeneration.sessionId ?? activeGeneration.id;
	const input = editDocumentReviewPreviewInput(controller._editor, {
		...preview,
		sessionId,
		turnId: activeGeneration.turnId,
	});
	controller.setStreamingReviewPreview(
		input ?? {
			sessionId,
			turnId: activeGeneration.turnId,
			operationIndex: preview.operationIndex,
			target: {
				kind: "insertion-point",
				blockId: preview.blockIds[0] ?? "",
				offset: 0,
			},
			text: "",
		},
		{ activeGeneration },
	);
}
