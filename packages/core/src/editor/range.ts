import type {
	DocumentRange,
	DocumentState,
	TextSelection,
	PenDocument,
	Point,
} from "@input/pen-types";
import { documentPreorderBlockIdsFromDoc } from "./documentPreorder";

/** Block order decides the first endpoint except within one block (N1). */
export function orderTextPoints(
	anchor: Point,
	focus: Point,
	firstBlockId: string,
) {
	const forward =
		anchor.blockId === focus.blockId
			? anchor.offset <= focus.offset
			: anchor.blockId === firstBlockId;
	return forward
		? { start: anchor, end: focus }
		: { start: focus, end: anchor };
}

export class DocumentRangeImpl implements DocumentRange {
	readonly start: { blockId: string; offset: number };
	readonly end: { blockId: string; offset: number };
	private readonly _anchor: { blockId: string; offset?: number };
	private readonly _focus: { blockId: string; offset?: number };
	private readonly _order: readonly string[];
	private readonly _startIndex: number;
	private readonly _endIndex: number;

	constructor(
		anchor: { blockId: string; offset?: number },
		focus: { blockId: string; offset?: number },
		doc: PenDocument | DocumentState,
	) {
		this._anchor = anchor;
		this._focus = focus;
		// Keep the cached snapshot and both endpoint indices from the same commit.
		const state = "preorderIndexOf" in doc;
		this._order = state
			? doc.preorderBlockIds()
			: documentPreorderBlockIdsFromDoc(doc);
		const anchorIdx = state
			? doc.preorderIndexOf(anchor.blockId)
			: this._order.indexOf(anchor.blockId);
		const focusIdx = state
			? doc.preorderIndexOf(focus.blockId)
			: this._order.indexOf(focus.blockId);
		this._startIndex = Math.min(anchorIdx, focusIdx);
		this._endIndex = Math.max(anchorIdx, focusIdx);

		const { start, end } = orderTextPoints(
			{ blockId: anchor.blockId, offset: anchor.offset ?? 0 },
			{ blockId: focus.blockId, offset: focus.offset ?? 0 },
			anchorIdx < focusIdx ? anchor.blockId : focus.blockId,
		);
		this.start = start;
		this.end = end;
	}

	get isMultiBlock(): boolean {
		return this.start.blockId !== this.end.blockId;
	}

	get blockRange(): string[] {
		if (this._startIndex < 0) return [];
		return this._order.slice(this._startIndex, this._endIndex + 1);
	}

	contains(point: { blockId: string; offset: number }): boolean {
		if (this._startIndex < 0) return false;
		const idx = this._order.indexOf(point.blockId);
		if (idx < this._startIndex || idx > this._endIndex) return false;
		if (idx === this._startIndex && point.offset < this.start.offset)
			return false;
		if (idx === this._endIndex && point.offset > this.end.offset)
			return false;
		return true;
	}

	overlaps(other: DocumentRange): boolean {
		// Each snapshot must still contain its own endpoints before comparing
		// them in this range's order. A stale selection has no block range.
		if (this._startIndex < 0 || !other.contains(other.start)) return false;
		const otherStartIdx = this._order.indexOf(other.start.blockId);
		const otherEndIdx = this._order.indexOf(other.end.blockId);
		if (otherStartIdx < 0 || otherEndIdx < 0) return false;
		return (
			this._startIndex <= otherEndIdx && otherStartIdx <= this._endIndex
		);
	}

	equals(other: DocumentRange): boolean {
		return (
			this.start.blockId === other.start.blockId &&
			this.start.offset === other.start.offset &&
			this.end.blockId === other.end.blockId &&
			this.end.offset === other.end.offset
		);
	}

	toTextSelection(): TextSelection {
		return {
			type: "text",
			anchor: {
				blockId: this._anchor.blockId,
				offset: this._anchor.offset ?? 0,
			},
			focus: {
				blockId: this._focus.blockId,
				offset: this._focus.offset ?? 0,
			},
		};
	}
}
