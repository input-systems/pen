import {
	fieldEditorHostFacet,
	inlineLogicalText,
	isCollapsed,
	isMultiBlock,
} from "@input/pen-core";
import type { FieldEditor } from "@input/pen-types";
import { head, tail } from "./autocompleteCompletionText";
import type { AutocompleteControllerHost } from "./autocompleteControllerHost";
import { setBlockedReason, setState } from "./autocompleteControllerState";
import { incrementPolicyInvalidationMetrics } from "./autocompleteControllerSnapshots";
import type {
	AutocompleteBlockedReason,
	AutocompletePolicyInvalidationStage,
	AutocompleteRequestContext,
} from "./types";

export function getFieldEditor(
	controller: AutocompleteControllerHost,
): FieldEditor | null {
	return (
		(controller._editor.facet(
			fieldEditorHostFacet,
		) as FieldEditor | null) ?? null
	);
}

export function buildContext(
	controller: AutocompleteControllerHost,
): AutocompleteRequestContext | null {
	const selection = controller._editor.selection;
	if (selection == null) {
		setBlockedReason(controller, "missing-context");
		return null;
	}
	if (selection.type !== "text") {
		setBlockedReason(controller, "selection-not-text");
		return null;
	}
	if (!isCollapsed(selection)) {
		setBlockedReason(controller, "selection-not-collapsed");
		return null;
	}
	if (isMultiBlock(selection)) {
		setBlockedReason(controller, "selection-multi-block");
		return null;
	}
	const fieldEditor = getFieldEditor(controller);
	if (!fieldEditor) {
		setBlockedReason(controller, "field-editor-unavailable");
		return null;
	}
	if (!fieldEditor.isEditing) {
		setBlockedReason(controller, "field-editor-not-editing");
		return null;
	}
	if (!fieldEditor.isFocused) {
		setBlockedReason(controller, "field-editor-not-focused");
		return null;
	}
	if (fieldEditor.isComposing) {
		setBlockedReason(controller, "field-editor-composing");
		return null;
	}
	return buildContextForPosition(
		controller,
		selection.focus.blockId,
		selection.focus.offset,
	);
}

export function buildContextForPosition(
	controller: AutocompleteControllerHost,
	blockId: string,
	offset: number,
): AutocompleteRequestContext | null {
	const block = controller._editor.getBlock(blockId);
	if (!block) {
		setBlockedReason(controller, "block-missing");
		return null;
	}
	const blockPolicyFailure = resolveContextEligibilityFailure(
		controller,
		block.id,
		block.type,
	);
	if (blockPolicyFailure) {
		setBlockedReason(controller, blockPolicyFailure);
		return null;
	}
	const blockText = inlineLogicalText(block);
	return {
		editor: controller._editor,
		blockId: block.id,
		blockType: block.type,
		offset,
		prefixText: tail(
			blockText.slice(0, offset),
			controller._maxPrefixChars,
		),
		suffixText: head(blockText.slice(offset), controller._maxSuffixChars),
		previousBlockText: tail(
			block.prev?.textContent() ?? "",
			controller._maxNeighborChars,
		),
		nextBlockText: head(
			block.next?.textContent() ?? "",
			controller._maxNeighborChars,
		),
	};
}

export function recordPolicyInvalidation(
	controller: AutocompleteControllerHost,
	policyFailure: AutocompleteBlockedReason,
	invalidationStage: AutocompletePolicyInvalidationStage | null,
): void {
	setBlockedReason(controller, policyFailure);
	if (invalidationStage) {
		setState(controller, {
			metrics: incrementPolicyInvalidationMetrics(
				controller._state.metrics,
				invalidationStage,
			),
			diagnostics: {
				...controller._state.diagnostics,
				lastPolicyInvalidationStage: invalidationStage,
			},
		});
	}
	if (
		invalidationStage ||
		controller._continuation.hasPrefetchedContinuation
	) {
		controller.dismiss("policy-change");
	}
}

export function invalidateForPolicyChange(
	controller: AutocompleteControllerHost,
): void {
	const activeBlockId =
		controller._continuation.sequence?.blockId ??
		getActiveSelectionBlockId(controller);
	if (!activeBlockId) {
		return;
	}
	const policyFailure = resolveCurrentBlockFailure(controller, activeBlockId);
	if (!policyFailure) {
		return;
	}
	const invalidationStage = getPolicyInvalidationStage(controller);
	recordPolicyInvalidation(controller, policyFailure, invalidationStage);
}

function getActiveSelectionBlockId(
	controller: AutocompleteControllerHost,
): string | null {
	const selection = controller._editor.selection;
	return selection?.type === "text" ? selection.focus.blockId : null;
}

function getPolicyInvalidationStage(
	controller: AutocompleteControllerHost,
): AutocompletePolicyInvalidationStage | null {
	if (
		controller._state.status === "scheduled" ||
		controller._state.status === "requesting"
	) {
		return controller._state.status;
	}
	if (
		controller._state.status === "showing" ||
		controller._continuation.sequence ||
		controller._continuation.hasPrefetchedContinuation
	) {
		return "showing";
	}
	return null;
}

export function resolveCurrentBlockFailure(
	controller: AutocompleteControllerHost,
	blockId: string,
): AutocompleteBlockedReason | null {
	const block = controller._editor.getBlock(blockId);
	if (!block) {
		return "block-missing";
	}
	return resolveContextEligibilityFailure(controller, block.id, block.type);
}

export function resolveContextEligibilityFailure(
	controller: AutocompleteControllerHost,
	blockId: string,
	blockType: string | null,
): AutocompleteBlockedReason | null {
	const blockPolicyFailure = resolveBlockPolicyFailure(controller, blockType);
	if (blockPolicyFailure) {
		return blockPolicyFailure;
	}
	const fieldEditor = getFieldEditor(controller) as
		(FieldEditor & { activeCellCoord?: { blockId: string } | null }) | null;
	if (
		fieldEditor?.activeCellCoord &&
		fieldEditor.activeCellCoord.blockId === blockId &&
		controller._state.blockPolicy.allowInTables !== true
	) {
		return "table-cell-active";
	}
	return null;
}

function resolveBlockPolicyFailure(
	controller: AutocompleteControllerHost,
	blockType: string | null,
): AutocompleteBlockedReason | null {
	if (!blockType) {
		return null;
	}
	const {
		allowedBlockTypes = [],
		deniedBlockTypes = [],
		allowInCodeBlocks,
		allowInTables,
	} = controller._state.blockPolicy;
	if (allowedBlockTypes.length && !allowedBlockTypes.includes(blockType))
		return "block-type-not-allowed";
	if (deniedBlockTypes.includes(blockType)) return "block-type-denied";
	if (blockType === "codeBlock" && allowInCodeBlocks === false)
		return "code-block-disabled";
	if (blockType === "table" && allowInTables !== true)
		return "table-disabled";
	return null;
}
