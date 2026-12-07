import { DATA_ATTRS } from "../utils/dataAttributes";
import { isDomHTMLElement } from "../utils/domNodes";

/**
 * The block element each root last resolved (SCALE4: one entry per root,
 * held weakly by the root). Typing, the caret and geometry ask for the same
 * block many times per keystroke; an attribute query walks the whole
 * document, so a hit that still carries the id inside the root is reused.
 */
const lastBlockElementByRoot = new WeakMap<HTMLElement, HTMLElement>();

/**
 * Safely query a block element by ID, escaping special characters to prevent
 * selector injection from untrusted CRDT data.
 */
export function queryBlockElement(
	root: HTMLElement,
	blockId: string,
): HTMLElement | null {
	const cached = lastBlockElementByRoot.get(root);
	if (
		cached &&
		cached.getAttribute(DATA_ATTRS.blockId) === blockId &&
		root.contains(cached)
	) {
		return cached;
	}
	const escaped =
		typeof CSS !== "undefined" && CSS.escape
			? CSS.escape(blockId)
			: blockId.replace(/(["\]\\])/g, "\\$1");
	const found = root.querySelector(
		`[${DATA_ATTRS.blockId}="${escaped}"]`,
	) as HTMLElement | null;
	if (found) lastBlockElementByRoot.set(root, found);
	return found;
}

/**
 * Find the inline content element for a given block.
 */
export function queryInlineElement(
	root: HTMLElement,
	blockId: string,
): HTMLElement | null {
	const blockEl = queryBlockElement(root, blockId);
	return blockEl ? findInlineContentElement(blockEl) : null;
}

/**
 * Find the ancestor block element for a given DOM node.
 */
export function findBlockElement(
	node: Node,
	root: HTMLElement,
): HTMLElement | null {
	let current: Node | null = node;
	while (current && current !== root) {
		if (
			isDomHTMLElement(current) &&
			current.hasAttribute(DATA_ATTRS.editorBlock)
		) {
			return current;
		}
		current = current.parentNode;
	}
	return null;
}

/**
 * Find this block's own inline content element.
 * A descendant `querySelector` would steal a nested child's inline from a
 * container that has none of its own (opened `emailQuote`), mapping the
 * container's 0..1 extent (N2) into that child's text.
 */
export function findInlineContentElement(
	blockEl: HTMLElement,
): HTMLElement | null {
	// A text block without a children host is its own inline content host
	// (one element per block, SCALE6).
	if (blockEl.hasAttribute(DATA_ATTRS.inlineContent)) return blockEl;
	for (const candidate of blockEl.querySelectorAll(
		`[${DATA_ATTRS.inlineContent}]`,
	)) {
		if (!isDomHTMLElement(candidate)) {
			continue;
		}
		if (candidate.closest(`[${DATA_ATTRS.editorBlock}]`) === blockEl) {
			return candidate;
		}
	}
	return null;
}
