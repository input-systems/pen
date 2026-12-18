import {
	createTextSelection,
	deepEqual,
	deriveContentMoves,
	getTextSelectionSlices,
	repairAnchor,
	sliceInlineDeltas,
	usesInlineTextSelection,
} from "@input/pen-core";
import type {
	BlockHandle,
	Editor,
	Point,
	TextSelection,
} from "@input/pen-types";

export interface RewriteRange {
	resolve(): { start: Point; end: Point } | null;
	unchangedSelection(): TextSelection | null;
	release(): void;
}

/** Keep edits exactly at either boundary outside a buffered rewrite (AN2).
 * The anchors locate the range. Equality only checks whether it is still
 * safe to replace, including atoms omitted by plain-text projection. */
export function trackRewriteRange(
	editor: Editor,
	selection: TextSelection,
): RewriteRange | null {
	const slices = getTextSelectionSlices(editor, selection);
	const first = slices[0];
	const last = slices[slices.length - 1];
	if (!first || !last) return null;
	// Structural endpoints (for example an image in a Markdown scope) have
	// a block identity and two edges, but no text at which to mint an anchor.
	function edge(block: BlockHandle, offset: number, assoc: -1 | 1) {
		const blockId = block.id;
		if (!usesInlineTextSelection(editor.schema.resolve(block.type))) {
			return { kind: "block" as const, blockId, offset };
		}
		return editor.anchors.create({ blockId, offset }, assoc);
	}
	const from = edge(first.block, first.from, 1);
	const to = edge(last.block, last.to, -1);
	if (!from || !to) return null;
	const source = contents(slices);
	let startAnchor = from;
	let endAnchor = to;
	const resolveEdge = (position: NonNullable<typeof from>) => {
		if (position.kind === "anchor") return editor.anchors.resolve(position);
		return editor.getBlock(position.blockId) ? position : null;
	};
	const resolve = () => {
		const start = resolveEdge(startAnchor);
		const end = resolveEdge(endAnchor);
		return start && end ? { start, end } : null;
	};
	return {
		resolve,
		unchangedSelection() {
			const range = resolve();
			if (!range) return null;
			const current = createTextSelection({
				anchor: range.start,
				focus: range.end,
			});
			return deepEqual(
				source,
				contents(getTextSelectionSlices(editor, current)),
			)
				? current
				: null;
		},
		release: editor.on("commit", (event) => {
			const moves = deriveContentMoves(
				event.summary,
				event.origin.intent,
			);
			if (startAnchor.kind === "anchor")
				startAnchor = repairAnchor(editor, startAnchor, moves);
			if (endAnchor.kind === "anchor")
				endAnchor = repairAnchor(editor, endAnchor, moves);
			// AN14 uses the last resolved position on the next split or merge.
			resolve();
		}),
	};
}

function contents(slices: ReturnType<typeof getTextSelectionSlices>) {
	return slices.map(({ block, from, to }) =>
		sliceInlineDeltas(block.inlineDeltas(), from, to),
	);
}
