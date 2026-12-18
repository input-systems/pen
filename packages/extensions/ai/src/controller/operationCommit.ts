import { replaceRangeOps } from "@input/pen-core";
import type {
	DocumentOp,
	StructuralOriginTag,
	TextSelection,
} from "@input/pen-types";
import type { AIMutationMode } from "../runtime/contracts";
import { stagesAsSuggestions } from "../runtime/mutationPolicy";
import { buildMutationReceipt } from "../runtime/mutationReceipt";
import type { AIMutationReceipt, AIRequestedOperation } from "../types";
import {
	aiGroupedApplyOptions,
	createSelectionSignature,
	resolveCommonSelectionMarks,
	resolveFullBlockTextSelection,
	resolveRequestedOperationConflict,
	resolveSelectionForRequestedOperation,
	resolveSelectionText,
} from "../helpers";
import type { AIControllerImpl } from "./aiController";
import { planBlockGeneration, type BlockGeneration } from "./blockGeneration";

type GenerationCommitContext = Pick<
	AIControllerImpl,
	"_editor" | "_suggestedOperationRunner" | "_recordCommitDebug" | "_state"
>;

type DocumentTransformTarget = Extract<
	AIRequestedOperation["target"],
	{ kind: "document" }
>;

type GenerationOptions = Pick<
	BlockGeneration,
	"contentFormat" | "mutationMode"
>;

export function commitRequestedOperationResult(
	controller: GenerationCommitContext,
	operation: AIRequestedOperation,
	text: string,
	sessionId: string | undefined,
	options: GenerationOptions,
): AIMutationReceipt {
	const editor = controller._editor;
	const conflictReason = resolveRequestedOperationConflict(
		editor,
		operation,
		createSelectionSignature(editor.selection),
	);
	if (conflictReason) {
		return buildMutationReceipt({
			status: "invalid",
			issues: [conflictReason],
		});
	}

	if (operation.kind === "rewrite-selection") {
		return commitRequestedSelection(
			controller,
			operation,
			text,
			sessionId,
			options,
		);
	}

	if (operation.kind === "rewrite-block") {
		const target =
			operation.target.kind === "block" ? operation.target : null;
		if (!target) {
			return buildMutationReceipt({
				status: "invalid",
				issues: ["The requested block rewrite target is invalid."],
			});
		}
		const selection = resolveFullBlockTextSelection(editor, target.blockId);
		if (selection && options.contentFormat === "text") {
			return commitSelectionRewrite(
				controller,
				selection,
				text,
				options.mutationMode,
				sessionId,
			);
		}
		return commitBufferedBlockGeneration(controller, {
			...options,
			text,
			sessionId,
			blockId: target.blockId,
			replaceTargetBlock: true,
		});
	}

	if (operation.kind === "document-transform") {
		return commitDocumentTransform(
			controller,
			operation,
			text,
			sessionId,
			options,
		);
	}

	const target = operation.target.kind === "block" ? operation.target : null;
	if (!target) {
		return buildMutationReceipt({
			status: "invalid",
			issues: ["The requested continuation target is invalid."],
		});
	}
	return commitBufferedBlockGeneration(controller, {
		mutationMode: options.mutationMode,
		contentFormat: "text",
		text,
		sessionId,
		blockId: target.blockId,
		insertionOffset: target.insertionOffset,
	});
}

function commitRequestedSelection(
	controller: GenerationCommitContext,
	operation: AIRequestedOperation,
	text: string,
	sessionId: string | undefined,
	options: GenerationOptions,
): AIMutationReceipt {
	const selection = resolveSelectionForRequestedOperation(
		controller._editor,
		operation,
	);
	if (!selection) {
		return buildMutationReceipt({
			status: "invalid",
			issues: [
				"The requested selection rewrite target is no longer available.",
			],
		});
	}
	const markdownBlockIds =
		options.contentFormat === "markdown" &&
		operation.target.kind === "scoped-range" &&
		operation.target.blockIds.length > 0
			? operation.target.blockIds
			: null;
	if (markdownBlockIds) {
		// A typed empty replacement explicitly removes the whole scope.
		// A nonempty reply that fails to parse must never delete that scope.
		if (text === "") {
			const ops = markdownBlockIds.map((blockId) => ({
				type: "delete-block" as const,
				blockId,
			}));
			return commitGenerationOps(
				controller,
				ops,
				options.mutationMode,
				sessionId,
			);
		}
		return commitBufferedBlockGeneration(controller, {
			...options,
			text,
			sessionId,
			blockId: markdownBlockIds[0]!,
			replaceBlockIds: markdownBlockIds,
		});
	}
	return commitSelectionRewrite(
		controller,
		selection,
		text,
		options.mutationMode,
		sessionId,
	);
}

function commitDocumentTransform(
	controller: GenerationCommitContext,
	operation: AIRequestedOperation,
	text: string,
	sessionId: string | undefined,
	options: GenerationOptions,
): AIMutationReceipt {
	const editor = controller._editor;
	const target = operation.target;
	if (target.kind !== "document") {
		return buildMutationReceipt({
			status: "invalid",
			issues: ["The requested document transform target is invalid."],
		});
	}
	const replaceBlockIds = target.blockIds;
	if (target.transform === "remove") {
		return commitDocumentRemoval(controller, replaceBlockIds, sessionId);
	}
	const targetBlockId = documentTransformBlockId(editor, target);
	if (!targetBlockId) {
		return buildMutationReceipt({
			status: "invalid",
			issues: [
				"The requested document transform target is no longer available.",
			],
		});
	}
	return commitBufferedBlockGeneration(controller, {
		...options,
		text,
		sessionId,
		blockId: targetBlockId,
		replaceTargetBlock:
			target.placement === "replace-blocks" ||
			target.placement === "replace-empty-block",
		replaceBlockIds,
	});
}

function documentTransformBlockId(
	editor: GenerationCommitContext["_editor"],
	target: DocumentTransformTarget,
) {
	return (
		target.activeBlockId ??
		target.blockIds?.[0] ??
		editor.lastBlock()?.id ??
		editor.firstBlock()?.id
	);
}

function commitDocumentRemoval(
	controller: GenerationCommitContext,
	replaceBlockIds: readonly string[] | undefined,
	sessionId: string | undefined,
): AIMutationReceipt {
	const editor = controller._editor;
	const ids = replaceBlockIds?.length
		? replaceBlockIds
		: editor.documentState.blockOrder;
	if (ids.some((id) => !editor.getBlock(id))) {
		return buildMutationReceipt({
			status: "invalid",
			issues: ["The removal target changed."],
		});
	}
	const ops = ids.map((blockId) => ({
		type: "delete-block" as const,
		blockId,
	}));
	return commitGenerationOps(
		controller,
		ops,
		"persistent-suggestions",
		sessionId,
	);
}

export function commitBufferedBlockGeneration(
	controller: GenerationCommitContext,
	input: BlockGeneration,
): AIMutationReceipt {
	const plan = planBlockGeneration(controller._editor, input);
	if ("issue" in plan) {
		return buildMutationReceipt({
			status: "invalid",
			issues: [plan.issue],
		});
	}
	const { ops, targetBlockCount } = plan;
	const receipt = commitGenerationOps(
		controller,
		ops,
		input.mutationMode,
		input.sessionId,
	);
	if (targetBlockCount) {
		controller._recordCommitDebug({
			attempted: true,
			succeeded:
				receipt.status === "applied" ||
				receipt.status === "staged_suggestions",
			executionPath: "scoped-replacement",
			fallback: {
				kind: "scoped-replacement",
				opsCount: ops.length,
				insertedBlockCount: ops.filter(
					(op) => op.type === "insert-block",
				).length,
				deletedBlockCount: targetBlockCount,
				targetBlockCount,
			},
		});
	}
	return receipt;
}

export function commitSelectionRewrite(
	controller: GenerationCommitContext,
	selection: TextSelection,
	text: string,
	mutationMode: AIMutationMode,
	sessionId?: string,
): AIMutationReceipt {
	const editor = controller._editor;
	const marks = resolveCommonSelectionMarks(editor, selection);
	const replacement = replaceRangeOps(editor, selection, text, marks ?? {});
	if (!replacement) {
		return buildMutationReceipt({
			status: "invalid",
			issues: [
				"The requested selection rewrite target is no longer available.",
			],
		});
	}

	const { ops, caret, structural } = replacement;
	if (!ops.length) return buildMutationReceipt({ status: "noop" });
	const contextChars = resolveSelectionText(editor, selection).length;
	const staged = stagesAsSuggestions(mutationMode);
	if (staged && structural?.kind === "merge") {
		// Moving a pending edit would replace its review identity. The
		// original and the proposed copy cannot share one suggestion mark.
		const source = editor.getBlock(structural.sourceBlockId);
		if (
			source?.meta("suggestion") ||
			source?.inlineDeltas().some((delta) => delta.attributes?.suggestion)
		) {
			return buildMutationReceipt({
				status: "invalid",
				issues: [
					"Resolve existing suggestions on the merged block before rewriting it.",
				],
			});
		}
	}
	const receipt = commitGenerationOps(
		controller,
		ops,
		mutationMode,
		sessionId,
		structural,
	);
	if (receipt.status === "applied") editor.selectTextRange(caret, caret);
	controller._recordCommitDebug({
		attempted: true,
		succeeded:
			receipt.status === "applied" ||
			receipt.status === "staged_suggestions",
		executionPath: "selection-replacement",
		contextChars,
		diffChars: text.length,
	});
	return receipt;
}

/** The pipeline can decline a valid plan. Only acknowledge a committed write. */
function commitGenerationOps(
	controller: GenerationCommitContext,
	ops: DocumentOp[],
	mode: AIMutationMode,
	sessionId?: string,
	structural?: StructuralOriginTag,
): AIMutationReceipt {
	if (!ops.length) return buildMutationReceipt({ status: "noop" });
	const editor = controller._editor;
	const before = editor.lastChangeSummary;
	const undoGroupId = controller._state.activeGeneration?.undoGroupId;
	const staged = stagesAsSuggestions(mode);
	if (staged) {
		controller._suggestedOperationRunner.apply(ops, sessionId, {
			undoGroupId,
		});
	} else {
		editor.apply(ops, {
			...aiGroupedApplyOptions(undoGroupId),
			structural,
		});
	}
	if (editor.lastChangeSummary === before) {
		return buildMutationReceipt({
			status: "invalid",
			issues: ["The editor declined the rewrite."],
		});
	}
	return buildMutationReceipt({
		status: staged ? "staged_suggestions" : "applied",
		ops,
	});
}
