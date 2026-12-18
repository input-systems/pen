import { isCollapsed } from "@input/pen-core";
import type { Editor } from "@input/pen-types";
import {
	readAllSuggestions,
	readSuggestionsFromBlock,
} from "../suggestions/persistent";
import type {
	AIRequestedOperation,
	AISessionTarget,
	PersistentBlockSuggestion,
	PersistentTextSuggestion,
} from "../types";
import { recreateTextSelection, resolveSessionTarget } from "./session";

export function resolveLiveInlineSelectionTarget(
	editor: Editor,
): Extract<AISessionTarget, { kind: "selection" }> | null {
	const selection = editor.selection;
	if (selection?.type !== "text" || isCollapsed(selection)) {
		return null;
	}
	const target = resolveSessionTarget(editor, "selection");
	return target.kind === "selection" ? target : null;
}

/**
 * A block-scoped rewrite replaces the blocks it was given instead of splicing
 * text inside one of them, so the span to re-anchor on is the blocks it staged,
 * not the blocks the operation names — those are the ones on their way out.
 */
function resolveStagedBlockRewriteTarget(
	editor: Editor,
	operation: AIRequestedOperation | undefined,
	suggestionIds: readonly string[],
): Extract<AISessionTarget, { kind: "selection" }> | null {
	if (
		operation?.kind !== "rewrite-selection" ||
		operation.target.kind !== "scoped-range"
	) {
		return null;
	}
	const insertedBlockIds = readAllSuggestions(editor)
		.filter(
			(suggestion): suggestion is PersistentBlockSuggestion =>
				suggestion.kind === "block" &&
				suggestion.action === "insert-block" &&
				suggestionIds.includes(suggestion.id),
		)
		.map((suggestion) => suggestion.blockId);
	const firstBlockId = insertedBlockIds[0];
	const lastBlockId = insertedBlockIds[insertedBlockIds.length - 1];
	if (!firstBlockId || !lastBlockId) {
		return null;
	}
	const lastBlock = editor.getBlock(lastBlockId);
	if (!lastBlock) {
		return null;
	}
	return {
		kind: "selection",
		blockId: firstBlockId,
		selection: recreateTextSelection(editor, {
			anchor: { blockId: firstBlockId, offset: 0 },
			focus: {
				blockId: lastBlockId,
				offset: lastBlock.length(),
			},
			blockRange: insertedBlockIds,
			isMultiBlock: insertedBlockIds.length > 1,
		}),
	};
}

type StagedTextSpan = {
	blockId: string;
	from: number;
	to: number;
	deletedLength: number;
	insertedLength: number;
};

/** The block a single-block selection rewrite targets. */
function singleBlockRewriteBlockId(
	operation: AIRequestedOperation | undefined,
): string | null {
	if (
		operation?.kind !== "rewrite-selection" ||
		operation.target.kind !== "selection" ||
		operation.target.anchor.blockId !== operation.target.focus.blockId
	) {
		return null;
	}
	return operation.target.anchor.blockId;
}

/**
 * Where a single-block selection rewrite's staged text lives now: from its
 * first suggestion to the end of its last. The request-time selection is no
 * re-anchoring source, because the rewrite lands on its tracked range and a
 * concurrent edit at or before the start moves that range (AN2, I13).
 */
function resolveStagedTextSpan(
	editor: Editor,
	operation: AIRequestedOperation | undefined,
	suggestionIds: readonly string[],
): StagedTextSpan | null {
	const blockId = singleBlockRewriteBlockId(operation);
	if (!blockId) {
		return null;
	}
	const span: StagedTextSpan = {
		blockId,
		from: Number.POSITIVE_INFINITY,
		to: Number.NEGATIVE_INFINITY,
		deletedLength: 0,
		insertedLength: 0,
	};
	for (const suggestion of readSuggestionsFromBlock(editor, blockId)) {
		if (
			suggestion.kind === "text" &&
			!suggestion.cell &&
			suggestionIds.includes(suggestion.id)
		) {
			addToSpan(span, suggestion);
		}
	}
	return span.to > span.from ? span : null;
}

function addToSpan(
	span: StagedTextSpan,
	suggestion: PersistentTextSuggestion,
): void {
	span.from = Math.min(span.from, suggestion.offset);
	span.to = Math.max(span.to, suggestion.offset + suggestion.length);
	if (suggestion.action === "delete") {
		span.deletedLength += suggestion.length;
	} else {
		span.insertedLength += suggestion.length;
	}
}

function singleBlockSelectionTarget(
	editor: Editor,
	blockId: string,
	from: number,
	to: number,
): Extract<AISessionTarget, { kind: "selection" }> {
	return {
		kind: "selection",
		blockId,
		selection: recreateTextSelection(editor, {
			anchor: { blockId, offset: from },
			focus: { blockId, offset: to },
			blockRange: [blockId],
			isMultiBlock: false,
		}),
	};
}

/**
 * A turn's target from what it staged: a block rewrite's blocks, or the
 * span of its text suggestions ending where `spanEnd` says.
 */
function resolveStagedTurnTarget(
	editor: Editor,
	operation: AIRequestedOperation | undefined,
	suggestionIds: readonly string[],
	spanEnd: (span: StagedTextSpan) => number | null,
): Extract<AISessionTarget, { kind: "selection" }> | null {
	const stagedBlockRewrite = resolveStagedBlockRewriteTarget(
		editor,
		operation,
		suggestionIds,
	);
	if (stagedBlockRewrite) {
		return stagedBlockRewrite;
	}
	const span = resolveStagedTextSpan(editor, operation, suggestionIds);
	const end = span ? spanEnd(span) : null;
	return span && end !== null
		? singleBlockSelectionTarget(editor, span.blockId, span.from, end)
		: null;
}

export function resolvePendingInlineSelectionTarget(
	editor: Editor,
	operation: AIRequestedOperation | undefined,
	suggestionIds: readonly string[],
): Extract<AISessionTarget, { kind: "selection" }> | null {
	return resolveStagedTurnTarget(
		editor,
		operation,
		suggestionIds,
		(span) => span.to,
	);
}

/**
 * Resolved before the accept it describes: accepting removes the turn's
 * staged deletions, all of which lie inside the span, so the inserted text
 * closes up behind the span's start.
 */
export function resolveAcceptedInlineSelectionTarget(
	editor: Editor,
	operation: AIRequestedOperation | undefined,
	suggestionIds: readonly string[],
): Extract<AISessionTarget, { kind: "selection" }> | null {
	return resolveStagedTurnTarget(editor, operation, suggestionIds, (span) =>
		span.insertedLength > 0 ? span.to - span.deletedLength : null,
	);
}
