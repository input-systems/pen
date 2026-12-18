import { isCollapsed } from "@input/pen-core";
import type { Editor, KeyBindingContext } from "@input/pen-types";

export function matchesBindingContext(
	editor: Editor,
	context: KeyBindingContext | undefined,
): boolean {
	if (!context) return true;

	const selection = editor.selection;
	const activeBlock = getActiveBlock(editor);

	if (
		context.blockType &&
		(!activeBlock || !context.blockType.includes(activeBlock.type))
	) {
		return false;
	}

	const collapsed = selection?.type === "text" && isCollapsed(selection);
	const hasSelection = selection !== null && !collapsed;
	if (
		context.hasSelection !== undefined &&
		hasSelection !== context.hasSelection
	)
		return false;
	if (context.collapsed !== undefined && collapsed !== context.collapsed)
		return false;

	if (
		context.withinLayout &&
		(!activeBlock || !isWithinLayout(activeBlock, context.withinLayout))
	) {
		return false;
	}

	return true;
}

function getActiveBlock(editor: Editor) {
	const selection = editor.selection;
	if (!selection) return null;

	if (selection.type === "text") {
		return editor.getBlock(selection.anchor.blockId);
	}

	if (selection.type === "block") {
		const blockId = selection.blockIds[0];
		return blockId ? editor.getBlock(blockId) : null;
	}

	if (selection.type === "cell") {
		return editor.getBlock(selection.blockId);
	}

	return null;
}

function isWithinLayout(
	block: NonNullable<ReturnType<typeof getActiveBlock>>,
	allowedLayoutTypes: readonly string[],
): boolean {
	let parent = block.layoutParent();
	while (parent) {
		if (allowedLayoutTypes.includes(parent.type)) {
			return true;
		}
		parent = parent.layoutParent();
	}

	return false;
}
