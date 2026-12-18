import { streamingTargetFacet } from "@input/pen-core";
import { getDocumentToolRuntime } from "@input/pen-tools";
import { generateId, type StreamingTarget } from "@input/pen-types";
import { buildFlowMarkdownRequestPrompt } from "../runtime/flowMarkdown";
import { routeAIRequest } from "../runtime/router";
import type { GenerationState } from "../types";
import type { AIControllerImpl } from "./aiController";
import { findRequestSession, startSeededGeneration } from "./generationStart";
import {
	buildSessionExecutionPrompt,
	EMPTY_TOOL_RUNTIME,
	isLocalRequestedOperation,
	resolveScopedSelectionRewriteContentFormat,
	resolveSelectionText,
	shouldReplaceEmptyMarkdownTarget,
	shouldTrimLeadingBlankBlockGenerationText,
} from "../helpers";
import {
	finalizeGenerationExecution,
	handleGenerationExecutionError,
} from "./generationExecutionFinalize";
import { trackRewriteRange, type RewriteRange } from "./rewriteRange";
import { runGenerationLoop } from "./generationExecutionLoop";
import {
	createSuggestionSpliceHead,
	lostRewriteTargetReceipt,
	resolveGenerationStreamingSink,
} from "./streamingSink";
import type {
	ExecuteGenerationInput,
	GenerationExecutionState,
} from "./generationExecutionState";

export async function executeGeneration(
	controller: AIControllerImpl,
	input: ExecuteGenerationInput,
): Promise<GenerationState> {
	if (!controller._model) throw new Error("No AI model configured");
	controller.cancelActiveGeneration();
	const range =
		input.target.type === "selection"
			? trackRewriteRange(controller._editor, input.target.selection)
			: null;
	try {
		return await runGeneration(controller, input, range);
	} finally {
		range?.release();
	}
}

type GenerationRequest = ExecuteGenerationInput &
	Pick<
		GenerationExecutionState,
		| "toolRuntime"
		| "abortController"
		| "baselineSuggestionIds"
		| "blockId"
		| "requestedOperation"
		| "selectionRange"
	>;

type GenerationPlan = GenerationRequest &
	Pick<GenerationExecutionState, "selectionScope" | "route" | "workingSet">;

function createGenerationRequest(
	controller: AIControllerImpl,
	input: ExecuteGenerationInput,
	selectionRange: RewriteRange | null,
): GenerationRequest {
	const { target, context } = input;
	const toolRuntime =
		getDocumentToolRuntime(controller._editor) ?? EMPTY_TOOL_RUNTIME;
	const abortController = new AbortController();
	controller._abortController = abortController;

	const baselineSuggestionIds = new Set(
		controller.getSuggestions().map((item) => item.id),
	);
	const blockId =
		target.type === "block"
			? target.blockId
			: (selectionRange?.resolve()?.start.blockId ??
				target.selection.anchor.blockId);
	const requestedOperation = context?.operation ?? null;
	return {
		...input,
		toolRuntime,
		abortController,
		baselineSuggestionIds,
		blockId,
		requestedOperation,
		selectionRange,
	};
}

async function runGeneration(
	controller: AIControllerImpl,
	input: ExecuteGenerationInput,
	selectionRange: RewriteRange | null,
): Promise<GenerationState> {
	const request = createGenerationRequest(controller, input, selectionRange);
	const {
		prompt,
		target,
		commandId,
		context,
		blockId,
		abortController,
		baselineSuggestionIds,
		requestedOperation,
	} = request;
	if (
		context?.surface === "bottom-chat" &&
		isLocalRequestedOperation(requestedOperation)
	) {
		return controller._executeLocalOperation({
			prompt,
			target,
			blockId,
			commandId,
			context,
			abortController,
			baselineSuggestionIds,
			operation: requestedOperation,
		});
	}
	const plan = await planGeneration(controller, request);
	const stream = prepareGenerationStream(controller, plan);
	const session = startGenerationSession(controller, plan);
	const state: GenerationExecutionState = {
		...plan,
		...stream,
		...session,
		currentText: "",
		blockStreamingStarted: false,
		suggestionSpliceHead:
			stream.streamingSink.kind === "suggestion-splice" &&
			target.type === "block"
				? createSuggestionSpliceHead(controller._editor, target)
				: null,
		shouldTrimLeadingBlankBlockText:
			target.type === "block" &&
			shouldTrimLeadingBlankBlockGenerationText(
				controller._editor.getBlock(blockId),
			),
		currentMutationReceipt: lostRewriteTargetReceipt({
			route: plan.route,
			streamingSink: stream.streamingSink,
		}),
	};
	try {
		// A lost rewrite target settles invalid without calling the model.
		const result: GenerationState = state.currentMutationReceipt
			? { ...state.seedGeneration, status: "complete" }
			: await runGenerationLoop(controller, state);
		return finalizeGenerationExecution(controller, state, result);
	} catch (error) {
		return handleGenerationExecutionError(controller, state, error);
	} finally {
		state.suggestionSpliceHead?.release();
	}
}

async function planGeneration(
	controller: AIControllerImpl,
	request: GenerationRequest,
): Promise<GenerationPlan> {
	const { prompt, target, requestedOperation, blockId, toolRuntime } =
		request;
	const { context: { surface, scope } = {} } = request;
	const selectionScope =
		requestedOperation?.kind === "rewrite-selection" &&
		requestedOperation.target.kind === "scoped-range"
			? "whole-blocks"
			: "partial";
	const requestedContentFormat =
		(target.type === "selection"
			? resolveScopedSelectionRewriteContentFormat(requestedOperation)
			: null) ?? controller._resolveContentFormat(target.type, surface);
	const route = routeAIRequest({
		prompt,
		selection: controller._editor.selection,
		blockType: controller._editor.getBlock(blockId)?.type ?? null,
		blockCount: controller._editor.blockCount(),
		suggestMode: controller._state.suggestMode,
		target: target.type,
		contentFormat: requestedContentFormat,
		surface,
		mutationPreference: controller._mutationPreference,
	});
	const buildWorkingSet = (decision: typeof route) =>
		controller._buildWorkingSet(
			toolRuntime,
			decision,
			target,
			blockId,
			prompt,
			scope,
			selectionScope,
		);
	const initial = await buildWorkingSet(route);
	const refined = controller._refineRouteWithWorkingSet(route, initial);
	const workingSet =
		refined.lane === route.lane ? initial : await buildWorkingSet(refined);
	return { ...request, selectionScope, route: refined, workingSet };
}

function prepareGenerationStream(
	controller: AIControllerImpl,
	plan: GenerationPlan,
) {
	const { target, route, selectionRange, blockId } = plan;
	const { context: { surface, replaceTargetBlock, replaceBlockIds } = {} } =
		plan;
	const contentFormat = route.contentFormat;
	const streamingTarget =
		(controller._editor.facet(
			streamingTargetFacet,
		) as StreamingTarget | null) ?? null;
	const shouldStreamDirectly = route.shouldStreamDirectly;
	const liveSelection = selectionRange?.unchangedSelection();
	const selectionSourceText = liveSelection
		? resolveSelectionText(controller._editor, liveSelection)
		: "";
	const shouldReplaceMarkdownTarget =
		replaceTargetBlock === true ||
		(contentFormat === "markdown" &&
			target.type === "block" &&
			(route.targetKind === "table" ||
				(surface === "bottom-chat" &&
					shouldReplaceEmptyMarkdownTarget(
						controller._editor.getBlock(blockId),
					))));
	const streamingSink = resolveGenerationStreamingSink({
		target,
		shouldStreamDirectly,
		contentFormat,
		mutationMode: route.mutationMode,
		editsArriveAsToolCalls: route.editsArriveAsToolCalls,
		surface,
		selectionRange: selectionRange?.resolve() ?? null,
		replaceTargetBlock: shouldReplaceMarkdownTarget,
		replaceBlockIds,
	});
	return {
		contentFormat,
		streamingTarget,
		selectionSourceText,
		shouldReplaceMarkdownTarget,
		streamingSink,
	};
}

function startGenerationSession(
	controller: AIControllerImpl,
	plan: GenerationPlan,
) {
	const {
		prompt,
		blockId,
		commandId,
		target,
		requestedOperation,
		route,
		workingSet,
	} = plan;
	const { surface, sessionId } = plan.context ?? {};
	const { contentFormat } = route;
	const sessionTurnId = sessionId ? generateId() : undefined;
	const existingSession = findRequestSession(controller, sessionId);
	const executionPrompt = buildSessionExecutionPrompt(
		existingSession,
		prompt,
	);
	const generationPrompt =
		contentFormat === "markdown"
			? buildFlowMarkdownRequestPrompt({
					prompt: executionPrompt,
					workingSet,
					editsArriveAsToolCalls: route.editsArriveAsToolCalls,
				})
			: executionPrompt;

	const generationId = generateId();
	const seedGeneration: GenerationState = {
		id: generationId,
		zoneId: generateId(),
		blockId,
		target: target.type,
		sessionId,
		turnId: sessionTurnId,
		surface,
		prompt,
		operation: requestedOperation,
		status: "streaming",
		tokenCount: 0,
		steps: [],
		undoGroupId: generationId,
		text: "",
		commandId,
		suggestionIds: [],
		route: route.lane,
		mutationMode: route.mutationMode,
		contentFormat,
		editsArriveAsToolCalls: route.editsArriveAsToolCalls,
		targetKind: route.targetKind,
		mutationReceipt: null,
		debug: {
			messageAssemblyLatencyMs: 0,
			firstToolStartMs: null,
			firstToolResultMs: null,
			firstVisibleTextMs: null,
			toolExecutionMs: 0,
			qualitySignals: {},
			routeConfidence: workingSet?.routeConfidence,
			structured: {
				targetKind: route.targetKind,
				validationIssueCount: 0,
			},
			commit: {
				attempted: false,
				succeeded: false,
			},
		},
	};
	startSeededGeneration(controller, {
		seedGeneration,
		sessionId,
		prompt,
		target,
		operation: requestedOperation,
		sessionTurnId,
		existingSession,
	});
	return {
		seedGeneration,
		sessionTurnId,
		existingSession,
		executionPrompt,
		generationPrompt,
	};
}
