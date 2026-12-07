import { DATA_ATTRS } from "../utils/dataAttributes";
import type { BackendAttachment } from "./backendAttachment";

/**
 * AX1: a contenteditable surface is tabbable only while it owns focus.
 *
 * Firefox 155 will not Shift-Tab out of a focused contenteditable that
 * carries tabindex="-1", so the focused surface takes 0. Once focus leaves,
 * the root returns to the tab order and the surface drops back to -1, so
 * native traversal never sees both the root and its surface as stops.
 */
export function bindSurfaceTabStop(
	attachment: BackendAttachment,
	element: HTMLElement,
): void {
	element.tabIndex = element.ownerDocument.activeElement === element ? 0 : -1;
	attachment.listen(element, "focus", () => {
		element.tabIndex = 0;
	});
	attachment.listen(element, "blur", () => {
		element.tabIndex = -1;
	});
}

/**
 * AX1: the surface leaves the tab order when its field is released. A
 * vanilla text block is one element (SCALE4), so the surface can be the block
 * host itself, which carries `tabindex="-1"` as a block: it keeps that value
 * instead of losing it, so a block edited once still takes focus like the
 * blocks never edited. Any other surface drops the attribute.
 */
export function releaseSurfaceTabStop(element: HTMLElement): void {
	if (element.hasAttribute(DATA_ATTRS.editorBlock)) {
		element.tabIndex = -1;
		return;
	}
	element.removeAttribute("tabindex");
}
