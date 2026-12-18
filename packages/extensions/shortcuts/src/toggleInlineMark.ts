import {
	fieldEditorHostFacet,
	getCommandRegistry,
	isCollapsed,
	toggleSelectionMark,
} from "@input/pen-core";
import type { Editor, FieldEditor } from "@input/pen-types";

/**
 * Toggle an inline mark over the current text selection, returning
 * whether the toggle was expressible. The mark is removed only when
 * every character in range already carries it; a partially marked range
 * gains the mark instead, which is what makes repeated presses
 * converge. On a collapsed selection there is no text to format, so the
 * mark becomes a pending mark on the attached field editor and applies
 * to the next typed character.
 *
 * The helper formats the selection itself instead of dispatching
 * `pen.toggleMark`, so a command handler can call it, a `pen.toggleMark`
 * override included: a dispatch from inside a handler only queues (D3).
 *
 * Returns `false` when the selection is not text, the mark is not in the
 * schema, or a collapsed toggle has no rich-text field editor to hold
 * the pending mark.
 */
export function toggleInlineMark(editor: Editor, markType: string): boolean {
	const selection = editor.selection;
	if (!selection || selection.type !== "text") return false;
	if (!editor.schema.resolveInline(markType)) return false;

	if (isCollapsed(selection)) return togglePendingMark(editor, markType);
	return formatSelection(editor, markType);
}

/**
 * Set an inline mark to an explicit value over the current text
 * selection, or clear it with `null`. Unlike
 * {@link toggleInlineMark} this does not read the existing marks, so it
 * suits marks carrying attributes a caller already holds — a link href,
 * a comment id — where toggling would discard them.
 *
 * Returns `false` when the selection is collapsed, is not text, or the
 * mark is not in the schema: there is no pending-mark equivalent for a
 * value the caller chose.
 */
export function setInlineMark(
	editor: Editor,
	markType: string,
	value: Record<string, unknown> | null,
): boolean {
	const selection = editor.selection;
	if (!selection || selection.type !== "text") return false;
	if (!editor.schema.resolveInline(markType)) return false;

	if (isCollapsed(selection)) return false;
	return formatSelection(editor, markType, value);
}

function getAttachedFieldEditor(editor: Editor): FieldEditor | null {
	return (editor.facet(fieldEditorHostFacet) as FieldEditor | null) ?? null;
}

/**
 * D4: a capability probe (`canDispatch`) hides the command registry and
 * swallows applies, but pending marks live on the field editor, outside
 * that view. In a probe the helpers only report what they would do.
 */
function isCapabilityProbe(editor: Editor): boolean {
	return !getCommandRegistry(editor);
}

function togglePendingMark(editor: Editor, markType: string): boolean {
	const fieldEditor = getAttachedFieldEditor(editor);
	if (
		fieldEditor?.inputMode !== "richtext" ||
		!fieldEditor.togglePendingMark
	) {
		return false;
	}
	if (isCapabilityProbe(editor)) return fieldEditor.isEditing;
	return fieldEditor.togglePendingMark(markType);
}

/**
 * Format the selection with core's `pen.toggleMark` logic, called directly
 * rather than dispatched (D3). The apply takes no origin: a direct call
 * commits as `user`, and inside a command handler the dispatch context's
 * origin applies (D2).
 */
function formatSelection(
	editor: Editor,
	markType: string,
	value?: Record<string, unknown> | null,
): boolean {
	const formatted = toggleSelectionMark(editor, { mark: markType, value });
	if (formatted && !isCapabilityProbe(editor)) {
		getAttachedFieldEditor(editor)?.clearPendingMarks?.();
	}
	return formatted;
}
