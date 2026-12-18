import {
	isCollapsed,
	createTextSelection,
	usesInlineTextSelection,
} from "@input/pen-core";
import { type Editor, type TextSelection } from "@input/pen-types";
import type { AIRequestedOperation, ResolvedEditTarget } from "../types";
import {
	createSelectionSignature,
	resolveBlockInsertionOffset,
} from "./selection";

export function createRewriteSelectionOperationFromResolvedTarget(
	editor: Editor,
	target: ResolvedEditTarget,
	promptIntent: string,
	documentVersion: number,
): AIRequestedOperation {
	const selection = createTextSelection(target);
	return {
		kind: "rewrite-selection",
		promptIntent,
		target: {
			...target,
			anchor: selection.anchor,
			focus: selection.focus,
			...(target.kind === "scoped-range"
				? { blockIds: [...target.blockIds] }
				: {}),
		},
		provenance: {
			documentVersion,
			selectionSignature: createSelectionSignature(selection),
			syncedGeneration: editor.documentState.generation,
		},
	};
}

export function createRewriteBlockOperation(
	editor: Editor,
	blockId: string,
	promptIntent: string,
	documentVersion: number,
): AIRequestedOperation {
	const block = editor.getBlock(blockId);
	return {
		kind: "rewrite-block",
		promptIntent,
		target: {
			kind: "block",
			blockId,
			blockType: block?.type ?? null,
			sourceText: block?.textContent() ?? "",
		},
		provenance: {
			documentVersion,
			syncedGeneration: editor.documentState.generation,
		},
	};
}

export function createContinueBlockOperation(
	editor: Editor,
	blockId: string,
	promptIntent: string,
	documentVersion: number,
): AIRequestedOperation {
	const block = editor.getBlock(blockId);
	return {
		kind: "continue-block",
		promptIntent,
		target: {
			kind: "block",
			blockId,
			blockType: block?.type ?? null,
			sourceText: block?.textContent() ?? "",
			insertionOffset: resolveContinueInsertionOffset(editor, blockId),
		},
		provenance: {
			documentVersion,
			syncedGeneration: editor.documentState.generation,
		},
	};
}

export function createDocumentTransformOperation(
	editor: Editor,
	activeBlockId: string | null,
	promptIntent: string,
	documentVersion: number,
	options?: {
		blockIds?: readonly string[];
		placement?:
			| "append-after-block"
			| "replace-empty-block"
			| "replace-blocks";
		transform?: "write" | "rewrite" | "remove";
	},
): AIRequestedOperation {
	return {
		kind: "document-transform",
		promptIntent,
		target: {
			kind: "document",
			activeBlockId,
			blockIds: options?.blockIds,
			placement: options?.placement,
			transform: options?.transform,
		},
		provenance: {
			documentVersion,
			syncedGeneration: editor.documentState.generation,
		},
	};
}

function resolveContinueInsertionOffset(
	editor: Editor,
	blockId: string,
): number {
	const selection = editor.selection;
	if (
		selection?.type === "text" &&
		isCollapsed(selection) &&
		selection.anchor.blockId === blockId
	) {
		return selection.anchor.offset;
	}
	return resolveBlockInsertionOffset(editor, blockId);
}

export function canUseLocalBlockTextOperation(
	editor: Editor,
	blockId: string,
): boolean {
	const block = editor.getBlock(blockId);
	if (!block) {
		return false;
	}
	const schema = editor.schema.resolve(block.type);
	if (!schema || !usesInlineTextSelection(schema)) {
		return false;
	}
	return resolveFullBlockTextSelection(editor, blockId) != null;
}

export function resolveFullBlockTextSelection(
	editor: Editor,
	blockId: string,
): TextSelection | null {
	const block = editor.getBlock(blockId);
	if (!block) {
		return null;
	}
	return createTextSelection({
		anchor: { blockId, offset: 0 },
		focus: { blockId, offset: block.length() },
	});
}
