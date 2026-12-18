import type {
	Editor,
	ModelOperationRangeTarget,
	TextSelection,
} from "@input/pen-types";
import { sliceInlineDeltas } from "../ops/recipes";
import {
	createTextSelection,
	getSelectionBlockRange,
	getTextSelectionSlices,
	textSelectionSlices,
} from "../selection/helpers";
import { textFromDeltas } from "../text/inlineTextRuns";

export type { ModelOperationRangeTarget };

export function resolveSelectionTargetBlockIds(
	editor: Editor,
	target: ModelOperationRangeTarget,
): string[] {
	if (target.kind === "scoped-range" && target.blockIds.length > 0) {
		return [...new Set(target.blockIds)].filter(
			(id) => editor.getBlock(id) != null,
		);
	}
	return getSelectionBlockRange(
		editor.documentState,
		createTextSelection(target),
	);
}

export function renderTextSlices(
	slices: ReturnType<typeof getTextSelectionSlices>,
	resolved = false,
): string {
	return slices
		.map(({ block, from, to }) =>
			textFromDeltas(
				sliceInlineDeltas(block.inlineDeltas(), from, to),
				resolved,
			),
		)
		.join("\n");
}

/** Slice at logical offsets before removing inline nodes or pending deletions. */
export function renderSelectionTargetText(
	editor: Editor,
	target: ModelOperationRangeTarget | TextSelection,
	options?: { resolved?: boolean },
): string {
	const selection = "kind" in target ? createTextSelection(target) : target;
	const slices =
		"kind" in target && target.kind === "scoped-range"
			? textSelectionSlices(
					resolveSelectionTargetBlockIds(editor, target).map((id) =>
						editor.getBlock(id)!,
					),
					selection,
				)
			: getTextSelectionSlices(editor, selection);
	if (!slices.length && "sourceText" in target) return target.sourceText;
	return renderTextSlices(slices, options?.resolved);
}

export function renderSelectionTargetBlockText(
	editor: Editor,
	target: ModelOperationRangeTarget,
	options?: {
		resolved?: boolean;
	},
): string {
	const blockIds = resolveSelectionTargetBlockIds(editor, target);
	if (blockIds.length === 0) {
		return target.sourceText;
	}
	return blockIds
		.map((blockId) => {
			const block = editor.getBlock(blockId);
			if (!block) {
				return "";
			}
			return options?.resolved
				? block.textContent({ resolved: true })
				: block.textContent();
		})
		.join("\n");
}
