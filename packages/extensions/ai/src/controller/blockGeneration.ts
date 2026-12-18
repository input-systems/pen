import { buildDocumentWriteOps } from "@input/pen-tools";
import type { BlockHandle, DocumentOp, Editor } from "@input/pen-types";
import {
	shouldReplaceEmptyMarkdownTarget,
	shouldTrimLeadingBlankBlockGenerationText,
	trimLeadingBlankBlockGenerationText,
} from "../helpers";
import type { AIContentFormat, AIMutationMode } from "../runtime/contracts";
import { normalizeFlowMarkdownOutput } from "../runtime/flowMarkdown";
import { stagesAsSuggestions } from "../runtime/mutationPolicy";

export interface BlockGeneration {
	blockId: string;
	text: string;
	contentFormat: AIContentFormat;
	mutationMode: AIMutationMode;
	sessionId?: string;
	insertionOffset?: number;
	replaceTargetBlock?: boolean;
	replaceBlockIds?: readonly string[];
}

/** Parse once. A missing target or an empty import must never queue a deletion. */
export function planBlockGeneration(
	editor: Editor,
	input: BlockGeneration,
): { ops: DocumentOp[]; targetBlockCount?: number } | { issue: string } {
	const { blockId, text, contentFormat } = input;
	const block = editor.getBlock(blockId);
	if (!block) {
		return {
			issue: "The target block was removed before the generation was ready.",
		};
	}
	if (contentFormat === "text") return planTextInsertion(block, input);

	const scopedIds = [...new Set(input.replaceBlockIds)];
	if (scopedIds.some((id) => !editor.getBlock(id))) {
		return {
			issue: "The block range changed before the replacement was ready.",
		};
	}
	const scoped = scopedIds.length > 0;
	const replace =
		scoped ||
		input.replaceTargetBlock ||
		shouldReplaceEmptyMarkdownTarget(block);
	// In review the original is still on screen. Show the proposal before it.
	const before =
		scoped || (replace && stagesAsSuggestions(input.mutationMode));
	const { ops } = buildDocumentWriteOps(editor, {
		format: "markdown",
		content: normalizeFlowMarkdownOutput(text),
		position: before
			? { before: scopedIds[0] ?? blockId }
			: { after: blockId },
		surface: scoped ? "ai-markdown-commit" : "ai-markdown",
	});
	if (!replace) return { ops };
	if (!ops.length)
		return { issue: "The Markdown replacement produced no blocks." };

	const targets = scoped ? scopedIds : [blockId];
	for (const id of targets) ops.push({ type: "delete-block", blockId: id });
	return { ops, targetBlockCount: scoped ? targets.length : undefined };
}

function planTextInsertion(
	block: BlockHandle,
	{ blockId, text, insertionOffset }: BlockGeneration,
): { ops: DocumentOp[] } {
	const insert = shouldTrimLeadingBlankBlockGenerationText(block)
		? trimLeadingBlankBlockGenerationText(text)
		: text;
	if (!insert.length) return { ops: [] };
	const offset = insertionOffset ?? block.length();
	return {
		ops: [
			{
				type: "splice-text",
				blockId,
				from: offset,
				to: offset,
				insert,
			},
		],
	};
}
