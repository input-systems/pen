/**
 * DOM↔editor selection mapping.
 * Converts between browser points/ranges and (blockId, offset) pairs.
 */

import { DATA_ATTRS } from "../utils/dataAttributes";
import { isDomElement, isDomHTMLElement } from "../utils/domNodes";
import {
	getBlockSelectionRoleFromType,
	getSelectionLengthForRole,
} from "../utils/blockSelectionSemantics";
import { domPointToLogicalOffset, getLogicalNodeLength } from "./inlineAtomDom";
import {
	findBlockElement,
	findInlineContentElement,
	queryBlockElement,
} from "./selectionDomQueries";

export interface SelectionPoint {
	blockId: string;
	offset: number;
}

export type SelectionBoundary = "start" | "end";

export interface DirectionalSelectionOffsets {
	anchor: number;
	focus: number;
	start: number;
	end: number;
}

export interface ResolveSelectionPointOptions {
	preferredBoundary?: SelectionBoundary;
	previousPoint?: SelectionPoint | null;
	/** Which edge of a non-collapsed native range the point is. */
	rangeEdge?: SelectionBoundary;
}

/**
 * The logical offset of a DOM point within an inline content container.
 * Public through `./field-editor/selectionBridge`; `domPointToLogicalOffset`
 * is the implementation.
 */
export function domPointToOffset(
	container: HTMLElement,
	targetNode: Node,
	targetOffset: number,
): number {
	return domPointToLogicalOffset(container, targetNode, targetOffset);
}

export function getBlockSurfaceRole(
	blockEl: HTMLElement,
): "editable-inline" | "structural" | "delegated" {
	const stamped = blockEl.getAttribute(DATA_ATTRS.surfaceRole);
	const role =
		stamped === "structural" || stamped === "delegated"
			? stamped
			: getBlockSelectionRoleFromType(
					blockEl.getAttribute(DATA_ATTRS.blockType),
				);
	// A delegated block with one text surface of its own (a code block) holds
	// text offsets, as core's selection does, whether or not expanded mode
	// has stamped it `delegated`; a table's cells do not.
	if (role === "delegated" && ownsTextSurface(blockEl)) {
		return "editable-inline";
	}
	return role;
}

function ownsTextSurface(blockEl: HTMLElement): boolean {
	const inlineEl = findInlineContentElement(blockEl);
	return (
		inlineEl !== null &&
		inlineEl.closest(`[${DATA_ATTRS.tableCell}]`) === null
	);
}

function getBlockTextLength(blockEl: HTMLElement): number {
	const inlineEl = findInlineContentElement(blockEl);
	if (inlineEl) {
		return getLogicalNodeLength(inlineEl);
	}
	return blockEl.textContent?.length ?? 0;
}

function getBlockSelectionLength(blockEl: HTMLElement): number {
	return getSelectionLengthForRole(
		getBlockSurfaceRole(blockEl),
		getBlockTextLength(blockEl),
	);
}

function getBoundaryOffset(
	blockEl: HTMLElement,
	side: SelectionBoundary,
): number {
	return side === "start" ? 0 : getBlockSelectionLength(blockEl);
}

function resolveBoundarySideFromOffset(
	currentOffset: number,
	maxOffset: number,
): SelectionBoundary {
	if (currentOffset <= 0) return "start";
	if (currentOffset >= maxOffset) return "end";
	return currentOffset <= maxOffset / 2 ? "start" : "end";
}

export function getBoundaryPointForBlockElement(
	blockEl: HTMLElement,
	side: SelectionBoundary,
): SelectionPoint | null {
	const blockId = blockEl.getAttribute("data-block-id");
	if (!blockId) return null;
	return {
		blockId,
		offset: getBoundaryOffset(blockEl, side),
	};
}

export function getBlockBoundaryPoint(
	root: HTMLElement,
	blockId: string,
	side: SelectionBoundary,
): SelectionPoint | null {
	const blockEl = queryBlockElement(root, blockId);
	if (!blockEl) return null;
	return getBoundaryPointForBlockElement(blockEl, side);
}

/**
 * Resolve a DOM selection point (node + offset within that node) into
 * a (blockId, characterOffset) pair relative to the editor root.
 */
export function resolveSelectionPoint(
	root: HTMLElement,
	node: Node,
	offset: number,
	options: ResolveSelectionPointOptions = {},
): SelectionPoint | null {
	const blockEl = findBlockElement(node, root);
	if (!blockEl) {
		return resolveBlockGapPoint(root, node, offset, options.rangeEdge);
	}
	const blockId = blockEl.getAttribute("data-block-id");
	if (!blockId) return null;

	const surfaceRole = getBlockSurfaceRole(blockEl);
	if (surfaceRole !== "editable-inline") {
		const inlineEl = findInlineContentElement(blockEl);
		const snappedSide =
			options.preferredBoundary ??
			(inlineEl && inlineEl.contains(node)
				? resolveBoundarySideFromOffset(
						domPointToLogicalOffset(inlineEl, node, offset),
						getBlockSelectionLength(blockEl),
					)
				: "start");
		return getBoundaryPointForBlockElement(blockEl, snappedSide);
	}

	const inlineEl = findInlineContentElement(blockEl);
	if (!inlineEl?.contains(node)) return { blockId, offset: 0 };
	return { blockId, offset: domPointToLogicalOffset(inlineEl, node, offset) };
}

/**
 * The inverse of `findDOMPoint` for a unit block (N2): the
 * projector writes such a block's `0..1` extent as the gaps around its
 * element, `(parent, index)` and `(parent, index + 1)`. A point in a gap
 * between block elements maps to the unit block on its left at 1, else the
 * unit block on its right at 0, else the nearer edge of a text block. The
 * start of a range prefers the unit block on its right: a gap between two
 * unit blocks is both "after the first" and "before the second", and the
 * projector writes a range that starts at the second as that gap.
 */
function resolveBlockGapPoint(
	root: HTMLElement,
	node: Node,
	offset: number,
	rangeEdge: SelectionBoundary | undefined,
): SelectionPoint | null {
	if (!isDomElement(node) || !root.contains(node)) return null;
	const before = node.childNodes[offset - 1];
	const after = node.childNodes[offset];
	const blockBefore = asBlockElement(before, "end");
	const blockAfter = asBlockElement(after, "start");
	if (rangeEdge === "start" && blockAfter && isUnitBlockElement(blockAfter)) {
		return getBoundaryPointForBlockElement(blockAfter, "start");
	}
	if (blockBefore && isUnitBlockElement(blockBefore)) {
		return getBoundaryPointForBlockElement(blockBefore, "end");
	}
	if (blockAfter && isUnitBlockElement(blockAfter)) {
		return getBoundaryPointForBlockElement(blockAfter, "start");
	}
	if (blockBefore) return getBoundaryPointForBlockElement(blockBefore, "end");
	if (blockAfter) return getBoundaryPointForBlockElement(blockAfter, "start");
	return null;
}

/** A block whose `0..1` extent the projector writes as the gaps around it (`findDOMPoint`). */
function isUnitBlockElement(blockEl: HTMLElement): boolean {
	return (
		!findInlineContentElement(blockEl) ||
		getBlockSurfaceRole(blockEl) !== "editable-inline"
	);
}

/**
 * The block element `node` is, or, for an AX1 list group or a SCALE6 chunk
 * wrapper, the block at its `edge`: a gap between two wrappers is the gap
 * between their edge blocks.
 */
function asBlockElement(
	node: Node | undefined,
	edge: "start" | "end",
): HTMLElement | null {
	if (!isDomHTMLElement(node)) return null;
	if (node.hasAttribute(DATA_ATTRS.editorBlock)) return node;
	if (
		!node.hasAttribute(DATA_ATTRS.blockChunk) &&
		!node.hasAttribute(DATA_ATTRS.listGroup)
	) {
		return null;
	}
	const child =
		edge === "start" ? node.firstElementChild : node.lastElementChild;
	return asBlockElement(child ?? undefined, edge);
}

/**
 * Maps `sel` inside `root` to editor (blockId, offset) pairs. It reads only
 * the `Selection` it is given; the reader's `domSelectionToEditor` supplies
 * the live one (S1).
 */
export function mapDomSelectionToEditor(
	root: HTMLElement,
	sel: Selection | null,
): { anchor: SelectionPoint; focus: SelectionPoint } | null {
	if (!sel || sel.rangeCount === 0) return null;

	const anchorNode = sel.anchorNode;
	const focusNode = sel.focusNode;
	if (!anchorNode || !focusNode) return null;
	if (!root.contains(anchorNode) || !root.contains(focusNode)) return null;

	const anchorEdge = anchorRangeEdge(sel);
	const anchor = resolveSelectionPoint(root, anchorNode, sel.anchorOffset, {
		rangeEdge: anchorEdge,
	});
	// A collapsed range has no edge, so its focus resolves exactly as its
	// anchor did: one walk of the field, not two, on every read-back.
	const focus =
		anchorEdge === undefined
			? anchor && { ...anchor }
			: resolveSelectionPoint(root, focusNode, sel.focusOffset, {
					rangeEdge: oppositeEdge(anchorEdge),
				});
	if (!anchor || !focus) return null;

	return { anchor, focus };
}

/** The range edge the anchor is on; undefined for a collapsed selection. */
function anchorRangeEdge(sel: Selection): SelectionBoundary | undefined {
	if (
		sel.anchorNode === sel.focusNode &&
		sel.anchorOffset === sel.focusOffset
	) {
		return undefined;
	}
	const range = sel.getRangeAt(0);
	return range.startContainer === sel.anchorNode &&
		range.startOffset === sel.anchorOffset
		? "start"
		: "end";
}

function oppositeEdge(
	edge: SelectionBoundary | undefined,
): SelectionBoundary | undefined {
	if (edge === undefined) return undefined;
	return edge === "start" ? "end" : "start";
}
