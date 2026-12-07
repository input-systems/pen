// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDistanceToRect } from "../../geometry/types";
import { DATA_ATTRS } from "../../utils/dataAttributes";
import {
	approximateInlineOffsetFromPoint,
	createInlineCaretRectReader,
} from "../selectionBridgeOffsets";

/**
 * G4's geometric fallback (a point no caret API resolves: a range extended
 * below the viewport) against a synthetic line layout. jsdom has no layout,
 * so `Range.getBoundingClientRect` is stubbed with one: fixed-width
 * characters wrapped every `LINE_CHARS`, some lines right-to-left (x runs
 * backward in logical order, G3), and a raised, taller "code" run. The
 * bounded line scan must return what scoring every offset returns, while
 * measuring only the lines around the point. Real line boxes are pinned by
 * the geometry conformance scenarios; this pins the search.
 */

const LINE_CHARS = 40;
const CHAR_WIDTH = 8;
const LINE_HEIGHT = 20;
const LINE_PITCH = 24;
const TOP = 100;
const LEFT = 10;
const RTL_LINES = new Set([1, 4]);

type Layout = {
	textLength: number;
	/** A raised, taller run (a code span, a larger font). */
	code: { start: number; end: number; raise: number; grow: number };
};

let measuredOffsets: number[] = [];
let originalRangeRect: PropertyDescriptor | undefined;

function logicalOffsetOf(container: Node, node: Node, offset: number): number {
	let total = 0;
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	for (let text = walker.nextNode(); text; text = walker.nextNode()) {
		if (text === node) return total + offset;
		total += (text as Text).data.length;
	}
	return total;
}

function characterBox(layout: Layout, offset: number): DOMRect {
	const line = Math.floor(offset / LINE_CHARS);
	const column = offset % LINE_CHARS;
	const visualColumn = RTL_LINES.has(line) ? LINE_CHARS - 1 - column : column;
	const { code } = layout;
	const inCode = offset >= code.start && offset < code.end;
	const top = TOP + line * LINE_PITCH - (inCode ? code.raise : 0);
	const height = LINE_HEIGHT + (inCode ? code.grow : 0);
	const left = LEFT + visualColumn * CHAR_WIDTH;
	return {
		x: left,
		y: top,
		left,
		top,
		right: left + CHAR_WIDTH,
		bottom: top + height,
		width: CHAR_WIDTH,
		height,
		toJSON: () => ({}),
	} as DOMRect;
}

function mountParagraph(text: string, layout: Layout): HTMLElement {
	const inline = document.createElement("span");
	inline.setAttribute(DATA_ATTRS.inlineContent, "");
	// Split the text over a few nodes, as marks do.
	inline.append(
		document.createTextNode(text.slice(0, layout.code.start)),
		Object.assign(document.createElement("code"), {
			textContent: text.slice(layout.code.start, layout.code.end),
		}),
		document.createTextNode(text.slice(layout.code.end)),
	);
	document.body.append(inline);
	return inline;
}

function installLayout(inline: HTMLElement, layout: Layout): void {
	Object.defineProperty(Range.prototype, "getBoundingClientRect", {
		configurable: true,
		value(this: Range) {
			const offset = logicalOffsetOf(
				inline,
				this.startContainer,
				this.startOffset,
			);
			measuredOffsets.push(offset);
			return characterBox(
				layout,
				Math.min(offset, layout.textLength - 1),
			);
		},
	});
}

/** The answer of scoring every offset, the pre-bound behavior. */
function fullScan(inline: HTMLElement, x: number, y: number): number {
	const caretRectAt = createInlineCaretRectReader(inline);
	const length = inline.textContent?.length ?? 0;
	let best = 0;
	let bestScore = Number.POSITIVE_INFINITY;
	for (let offset = 0; offset <= length; offset++) {
		const { dx, dy } = getDistanceToRect(caretRectAt(offset), x, y);
		const score = dy * 1000 + dx;
		if (score < bestScore) {
			bestScore = score;
			best = offset;
		}
	}
	return best;
}

describe("approximateInlineOffsetFromPoint bounded line scan (G4, G3)", () => {
	let text = "";
	let inline: HTMLElement | null = null;

	function mount(length: number, code: Layout["code"]): HTMLElement {
		text = "abcdefghij".repeat(Math.ceil(length / 10)).slice(0, length);
		const layout = { textLength: length, code };
		inline = mountParagraph(text, layout);
		installLayout(inline, layout);
		return inline;
	}

	beforeEach(() => {
		originalRangeRect = Object.getOwnPropertyDescriptor(
			Range.prototype,
			"getBoundingClientRect",
		);
		measuredOffsets = [];
	});

	afterEach(() => {
		inline?.remove();
		if (originalRangeRect) {
			Object.defineProperty(
				Range.prototype,
				"getBoundingClientRect",
				originalRangeRect,
			);
		} else {
			delete (Range.prototype as { getBoundingClientRect?: unknown })
				.getBoundingClientRect;
		}
	});

	it("returns the full scan's offset for points across LTR, RTL and code-run lines", () => {
		const inline = mount(400, { start: 205, end: 215, raise: 3, grow: 4 });
		const lineCount = Math.ceil(text.length / LINE_CHARS);
		const ys = [TOP - 30, TOP + LINE_PITCH * lineCount + 40];
		for (let line = 0; line < lineCount; line++) {
			const top = TOP + line * LINE_PITCH;
			ys.push(top + 1, top + LINE_HEIGHT / 2, top + LINE_HEIGHT + 2);
		}
		const xs = [LEFT - 20, LEFT + 3, LEFT + 157, LEFT + 319, 900];
		for (const y of ys) {
			for (const x of xs) {
				const expected = fullScan(inline, x, y);
				expect(
					approximateInlineOffsetFromPoint(inline, x, y),
					`x=${x} y=${y}`,
				).toBe(expected);
			}
		}
	});

	it("measures only the lines around the point, not the whole paragraph", () => {
		const inline = mount(400, { start: 205, end: 215, raise: 3, grow: 4 });
		const y = TOP + 6 * LINE_PITCH + LINE_HEIGHT / 2;
		measuredOffsets = [];
		const offset = approximateInlineOffsetFromPoint(inline, LEFT + 100, y);
		expect(Math.floor(offset / LINE_CHARS)).toBe(6);
		const distinct = new Set(measuredOffsets);
		// The binary search plus the target line and its neighbours: about
		// three lines of 40, against 400 offsets measured twice before.
		expect(distinct.size).toBeLessThan(4 * LINE_CHARS);
		expect(measuredOffsets.length).toBe(distinct.size);
	});

	it("keeps the first offset on a tie, as the full scan does", () => {
		const inline = mount(400, { start: 205, end: 215, raise: 3, grow: 4 });
		// Past the right edge of an LTR line: its last caret and the next
		// line's first caret can tie; both scans take the earlier offset.
		const y = TOP + 2 * LINE_PITCH + LINE_HEIGHT + 2;
		expect(approximateInlineOffsetFromPoint(inline, 900, y)).toBe(
			fullScan(inline, 900, y),
		);
	});

	it("finds a taller run on the line above that reaches past the gap between lines", () => {
		// The code run ends four columns before its line does and its box
		// reaches 9 px below the line, past the 4 px gap. A point at the top
		// of the short last line, far to the right, is nearest that run: the
		// scan must not stop at the plain characters after it.
		const inline = mount(6 * LINE_CHARS + 5, {
			start: 5 * LINE_CHARS + 30,
			end: 5 * LINE_CHARS + 36,
			raise: 3,
			grow: 12,
		});
		const y = TOP + 6 * LINE_PITCH + 1;
		const expected = fullScan(inline, 900, y);
		expect(Math.floor(expected / LINE_CHARS)).toBe(5);
		expect(approximateInlineOffsetFromPoint(inline, 900, y)).toBe(expected);
	});
});
