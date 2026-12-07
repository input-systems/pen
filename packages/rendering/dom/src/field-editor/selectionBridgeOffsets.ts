import {
	nextGraphemeBoundary,
	previousGraphemeBoundary,
} from "@input/pen-core";
import { findEmptyBlockPlaceholder } from "./emptyBlockPlaceholder";
import {
	findLogicalDOMPoint,
	getInlineAtomPointerOffset,
	getLogicalNodeLength,
	getLogicalTextContent,
} from "./inlineAtomDom";
import {
	findInlineContentElement,
	queryBlockElement,
} from "./selectionDomQueries";
import type { SelectionPoint } from "./selectionBridge";
import { getBlockSurfaceRole } from "./selectionMapping";
import { getDistanceToRect } from "../geometry/types";

export function getSelectionPointRect(
	root: HTMLElement,
	point: SelectionPoint,
): DOMRect | null {
	const domPoint = findDOMPoint(root, point.blockId, point.offset);
	if (!domPoint) return null;

	const blockEl = queryBlockElement(root, point.blockId);
	const inlineEl = blockEl ? findInlineContentElement(blockEl) : null;
	if (!inlineEl) return null;

	const doc = root.ownerDocument;
	if (!doc) return null;

	const range = doc.createRange();
	range.setStart(domPoint.node, domPoint.offset);
	range.collapse(true);

	const rangeRectGetter = (
		range as Range & { getBoundingClientRect?: () => DOMRect }
	).getBoundingClientRect;
	if (typeof rangeRectGetter === "function") {
		const rect = rangeRectGetter.call(range);
		if (rect.height > 0 || rect.width > 0) {
			return rect;
		}
	}

	return getInlineCaretRectFromOffset(inlineEl, point.offset);
}

export function getTextSelectionClientRects(
	root: HTMLElement,
	selection: {
		anchor: SelectionPoint;
		focus: SelectionPoint;
	},
): DOMRect[] {
	const doc = root.ownerDocument;
	if (!doc) {
		return [];
	}

	const anchorPoint = findDOMPoint(
		root,
		selection.anchor.blockId,
		selection.anchor.offset,
	);
	const focusPoint = findDOMPoint(
		root,
		selection.focus.blockId,
		selection.focus.offset,
	);
	if (!anchorPoint || !focusPoint) {
		return [];
	}

	const range = doc.createRange();
	try {
		range.setStart(anchorPoint.node, anchorPoint.offset);
		range.setEnd(focusPoint.node, focusPoint.offset);
	} catch {
		// reversed endpoints; try the swapped range.
		range.setStart(focusPoint.node, focusPoint.offset);
		range.setEnd(anchorPoint.node, anchorPoint.offset);
	}

	const rangeClientRectGetter = (
		range as Range & { getClientRects?: () => DOMRectList | DOMRect[] }
	).getClientRects;
	const clientRects =
		typeof rangeClientRectGetter === "function"
			? Array.from(rangeClientRectGetter.call(range))
			: [];
	if (clientRects.length > 0) {
		return clientRects.filter((rect) => rect.width > 0 || rect.height > 0);
	}

	const rangeRectGetter = (
		range as Range & { getBoundingClientRect?: () => DOMRect }
	).getBoundingClientRect;
	if (typeof rangeRectGetter !== "function") {
		return [];
	}

	const boundingRect = rangeRectGetter.call(range);
	return boundingRect.width > 0 || boundingRect.height > 0
		? [boundingRect]
		: [];
}

/**
 * Find the DOM text node and offset for a given (blockId, characterOffset).
 */
export function findDOMPoint(
	root: HTMLElement,
	blockId: string,
	charOffset: number,
): { node: Node; offset: number } | null {
	const blockEl = queryBlockElement(root, blockId);
	if (!blockEl) return null;

	const inlineEl = findInlineContentElement(blockEl);
	if (!inlineEl || getBlockSurfaceRole(blockEl) !== "editable-inline") {
		return findBlockUnitDOMPoint(blockEl, charOffset);
	}

	return findLogicalDOMPoint(inlineEl, charOffset);
}

/**
 * A block with no text position of its own — divider, image, a host's
 * sealed region, a table, whose cells are not its offsets — maps its `0..1`
 * unit extent (N2) to the DOM points around the element instead of a point
 * inside it. Inside the expanded host such a block is not editable, and
 * WebKit moves a native endpoint inside it to the nearest editable position.
 */
function findBlockUnitDOMPoint(
	blockEl: HTMLElement,
	charOffset: number,
): { node: Node; offset: number } | null {
	const parent = blockEl.parentNode;
	if (!parent) return null;

	const index = [...parent.childNodes].indexOf(blockEl);
	if (index < 0) return null;

	return { node: parent, offset: charOffset <= 0 ? index : index + 1 };
}

/** UAX #29 grapheme clusters, as `normalPosition.ts`; locale does not change them. */
const GRAPHEME_LOCALE = "und";
const WRAPPED_LINE_HYSTERESIS_PX = 6;
const WRAPPED_LINE_HORIZONTAL_SLACK_PX = 12;
const WRAPPED_LINE_DELTA_PX = 1;

function getCharacterRectAtOffset(
	container: HTMLElement,
	charOffset: number,
): DOMRect | null {
	const domPoint = findLogicalDOMPoint(container, charOffset);
	const range = container.ownerDocument.createRange();
	try {
		range.setStart(domPoint.node, domPoint.offset);
		range.setEnd(domPoint.node, domPoint.offset);
	} catch {
		// detached or out-of-range DOM point.
		return null;
	}
	const rangeRectGetter = (
		range as Range & { getBoundingClientRect?: () => DOMRect }
	).getBoundingClientRect;
	if (typeof rangeRectGetter === "function") {
		const rect = rangeRectGetter.call(range);
		if (rect.width > 0 || rect.height > 0) {
			return rect;
		}
	}

	return null;
}

function getInlineCaretRectFromOffset(
	inlineEl: HTMLElement,
	offset: number,
): DOMRect {
	return createInlineCaretRectReader(inlineEl)(offset);
}

/**
 * The caret box at a logical offset of one inline element, for a pass that
 * measures many offsets with the DOM unchanged (the pointer fallback). The
 * field's logical length is read once, each character's range rect at most
 * once (the caret at `n` reads the characters at `n - 1` and `n`), and the
 * inline element's own box only when a fallback needs it.
 */
export function createInlineCaretRectReader(
	inlineEl: HTMLElement,
	textLength = getLogicalNodeLength(inlineEl),
): (offset: number) => DOMRect {
	const characterRects = new Map<number, DOMRect | null>();
	let inlineRect: DOMRect | null = null;

	const characterRectAt = (charOffset: number): DOMRect | null => {
		let rect = characterRects.get(charOffset);
		if (rect === undefined) {
			rect = getCharacterRectAtOffset(inlineEl, charOffset);
			characterRects.set(charOffset, rect);
		}
		return rect;
	};
	const readInlineRect = (): DOMRect => {
		inlineRect ??= (
			findEmptyBlockPlaceholder(inlineEl) ?? inlineEl
		).getBoundingClientRect();
		return inlineRect;
	};

	return (offset) => {
		if (textLength <= 0) {
			const rect = readInlineRect();
			return caretRect(rect.left, rect.top, rect.height);
		}

		if (offset <= 0) {
			const firstRect = characterRectAt(0) ?? readInlineRect();
			return caretRect(firstRect.left, firstRect.top, firstRect.height);
		}

		if (offset >= textLength) {
			const lastRect = characterRectAt(textLength - 1);
			if (lastRect) {
				return caretRect(lastRect.right, lastRect.top, lastRect.height);
			}
			const rect = readInlineRect();
			return caretRect(rect.right, rect.top, rect.height);
		}

		const previousRect = characterRectAt(offset - 1);
		const nextRect = characterRectAt(offset);
		if (previousRect && nextRect && nextRect.top > previousRect.top + 1) {
			return caretRect(nextRect.left, nextRect.top, nextRect.height);
		}
		if (previousRect) {
			return caretRect(
				previousRect.right,
				previousRect.top,
				previousRect.height,
			);
		}
		const sourceRect = nextRect ?? readInlineRect();
		return caretRect(sourceRect.left, sourceRect.top, sourceRect.height);
	};
}

/** A zero-width caret box at `left`, `top`. */
function caretRect(left: number, top: number, height: number): DOMRect {
	return {
		x: left,
		y: top,
		left,
		top,
		right: left,
		bottom: top + height,
		width: 0,
		height,
		toJSON() {
			return {};
		},
	} as DOMRect;
}

function stabilizeWrappedLineOffset(
	caretRectAt: (offset: number) => DOMRect,
	candidateOffset: number,
	clientX: number,
	clientY: number,
	previousOffset: number | null | undefined,
): number {
	if (previousOffset == null || previousOffset === candidateOffset) {
		return candidateOffset;
	}

	const previousRect = caretRectAt(previousOffset);
	const candidateRect = caretRectAt(candidateOffset);
	if (
		Math.abs(previousRect.top - candidateRect.top) <= WRAPPED_LINE_DELTA_PX
	) {
		return candidateOffset;
	}

	const previousMetrics = getDistanceToRect(
		previousRect,
		clientX,
		clientY,
	);
	const candidateMetrics = getDistanceToRect(
		candidateRect,
		clientX,
		clientY,
	);
	const isNearWrappedBoundary =
		previousMetrics.dy <= WRAPPED_LINE_HYSTERESIS_PX &&
		candidateMetrics.dy <= WRAPPED_LINE_HYSTERESIS_PX;
	if (!isNearWrappedBoundary) {
		return candidateOffset;
	}

	const shouldPreservePreviousLine =
		previousMetrics.dx <=
			candidateMetrics.dx + WRAPPED_LINE_HORIZONTAL_SLACK_PX &&
		previousMetrics.dy <= candidateMetrics.dy + WRAPPED_LINE_DELTA_PX;
	return shouldPreservePreviousLine ? previousOffset : candidateOffset;
}

/**
 * G4: a pointer offset is a normal position. The geometric scan measures
 * every code unit, so a point over a cluster (a ZWJ emoji, a surrogate
 * pair) can land inside it; take the nearer of the cluster's two edges.
 */
function snapToGraphemeBoundary(
	inlineEl: HTMLElement,
	offset: number,
	scoreAt: (offset: number) => number,
): number {
	const text = getLogicalTextContent(inlineEl);
	const previous = previousGraphemeBoundary(text, offset, GRAPHEME_LOCALE);
	const next = nextGraphemeBoundary(text, previous, GRAPHEME_LOCALE);
	if (next === offset || previous === offset) {
		return offset;
	}
	return scoreAt(previous) <= scoreAt(next) ? previous : next;
}

export function approximateInlineOffsetFromPoint(
	inlineEl: HTMLElement,
	clientX: number,
	clientY: number,
	previousOffset?: number | null,
): number {
	const textLength = getLogicalNodeLength(inlineEl);
	if (textLength <= 0) return 0;
	const inlineAtomOffset = getInlineAtomPointerOffset(
		inlineEl,
		clientX,
		clientY,
	);
	if (inlineAtomOffset !== null) {
		return inlineAtomOffset;
	}

	const caretRectAt = createInlineCaretRectReader(inlineEl, textLength);
	const scoreAt = (offset: number): number => {
		const { dx, dy } = getDistanceToRect(caretRectAt(offset), clientX, clientY);
		return dy * 1000 + dx;
	};

	return stabilizeWrappedLineOffset(
		caretRectAt,
		snapToGraphemeBoundary(
			inlineEl,
			nearestOffsetOnPointLines(caretRectAt, textLength, clientY, scoreAt),
			scoreAt,
		),
		clientX,
		clientY,
		previousOffset,
	);
}

/**
 * G4: the offset of `0..textLength` with the lowest `dy * 1000 + dx` score
 * (the first on a tie), the answer of scoring every offset, from the lines
 * around `clientY` alone. Line assignment is monotonic in logical offset —
 * a later offset is never on an earlier line — while x within a line is not
 * (a bidi line reorders its runs, G3), so the scan bounds the lines and
 * scores every offset on them. A binary search finds the first caret whose
 * box is not wholly above the point; the scan walks out from it both ways
 * and stops once a caret is far enough above (or below) the point that no
 * offset beyond it can score lower. "Far enough" allows one caret height of
 * slack, the most an offset beyond can sit back toward the point on its own
 * line (a code span's box, a taller run). Scoring every offset measured the
 * whole paragraph, twice per offset, at each step of a range extended below
 * the viewport.
 */
function nearestOffsetOnPointLines(
	caretRectAt: (offset: number) => DOMRect,
	textLength: number,
	clientY: number,
	scoreAt: (offset: number) => number,
): number {
	let low = 0;
	let high = textLength;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (caretRectAt(middle).bottom < clientY) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}

	let bestOffset = low;
	let bestScore = scoreAt(low);
	let slack = caretRectAt(low).height;

	for (let offset = low - 1; offset >= 0; offset--) {
		const rect = caretRectAt(offset);
		slack = Math.max(slack, rect.height);
		const score = scoreAt(offset);
		if (score <= bestScore) {
			bestScore = score;
			bestOffset = offset;
		}
		if ((clientY - rect.bottom - slack) * 1000 > bestScore) break;
	}

	slack = caretRectAt(low).height;
	for (let offset = low + 1; offset <= textLength; offset++) {
		const rect = caretRectAt(offset);
		slack = Math.max(slack, rect.height);
		const score = scoreAt(offset);
		if (score < bestScore) {
			bestScore = score;
			bestOffset = offset;
		}
		if ((rect.top - slack - clientY) * 1000 > bestScore) break;
	}

	return bestOffset;
}
