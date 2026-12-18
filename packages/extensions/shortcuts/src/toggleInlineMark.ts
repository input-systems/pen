import {
	fieldEditorHostFacet,
	getCommandRegistry,
	isCollapsed,
	toggleMark,
	type CommandDispatchContext,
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
 * Returns `false` when the selection is not text, the mark is not in the
 * schema, or a collapsed toggle has no rich-text field editor to hold
 * the pending mark.
 */
export function toggleInlineMark(
	editor: Editor,
	markType: string,
	context?: CommandDispatchContext,
): boolean {
	const selection = editor.selection;
	if (!selection || selection.type !== "text") return false;
	if (!editor.schema.resolveInline(markType)) return false;

	const fieldEditor = getAttachedFieldEditor(editor);
	if (dispatchMark(editor, markType, fieldEditor, undefined, context))
		return true;
	if (!isCollapsed(selection) || fieldEditor?.inputMode !== "richtext") {
		return false;
	}
	return fieldEditor.togglePendingMark?.(markType) ?? false;
}

function getAttachedFieldEditor(editor: Editor): FieldEditor | null {
	return (editor.facet(fieldEditorHostFacet) as FieldEditor | null) ?? null;
}

function dispatchMark(
	editor: Editor,
	mark: string,
	fieldEditor: FieldEditor | null,
	value?: Record<string, unknown> | null,
	context?: CommandDispatchContext,
): boolean {
	const handled = getCommandRegistry(editor)?.dispatch(
		toggleMark,
		{ mark, value },
		context,
	);
	if (!handled) return false;
	fieldEditor?.clearPendingMarks?.();
	return true;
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
	return dispatchMark(
		editor,
		markType,
		getAttachedFieldEditor(editor),
		value,
	);
}
