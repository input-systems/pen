import { mapOffsetThroughSplices } from "@input/pen-core";
import type { ChangeSummary, TextSplice } from "@input/pen-types";

import {
	splitsSurrogatePair,
	type NativeRange,
	type Projection,
} from "./projection";

interface PendingChange {
	revision: number;
	// planned on first use, so the paragraph that input lands in keeps its place when another writer moved paragraphs
	splices?: TextSplice[];
	plan: (input: NativeRange) => TextSplice[];
	// a structural commit can move deleted text elsewhere, so input inside it has no known place
	structural: boolean;
	// a continued native insertion stays together before any unseen text at its trailing edge
	typingEnd?: number;
}

function getTextDifference(before: string, after: string, offset = 0) {
	let from = 0;
	while (from < before.length && before[from] === after[from]) from++;
	if (splitsSurrogatePair(before, from) || splitsSurrogatePair(after, from))
		from--;
	let tail = 0;
	while (
		tail < Math.min(before.length, after.length) - from &&
		before[before.length - tail - 1] === after[after.length - tail - 1]
	)
		tail++;
	if (
		splitsSurrogatePair(before, before.length - tail) ||
		splitsSurrogatePair(after, after.length - tail)
	)
		tail--;
	return {
		from: offset + from,
		to: offset + before.length - tail,
		insertLength: after.length - from - tail,
	};
}

// anchor surviving blocks by ID: one remote commit can change the structure and several runs inside one block
function getSplices(
	before: Projection,
	after: Projection,
	summary: ChangeSummary,
	input: NativeRange,
) {
	const changed = new Map(
		summary.blockText.map(({ blockId, splices }) => [blockId, splices]),
	);
	const blocks = [];
	for (const current of after.blocks.values()) {
		const prior = before.blocks.get(current.id);
		if (!prior) continue;
		const block = {
			oldStart: prior.start,
			oldEnd: prior.end,
			newStart: current.start,
			newEnd: current.end,
			splices: changed.get(current.id),
		};
		blocks.push(block);
		const [splice, ...rest] = block.splices ?? [];
		const length = prior.end - prior.start;
		if (
			!splice ||
			rest.length ||
			splice.to !== length ||
			(splice.insertLength > 0 && splice.from !== length)
		)
			continue;
		// a split moves a block's end into a new block after it, a join appends the removed block after it (AN14)
		const split = !splice.insertLength;
		const [source, target] = split ? [after, before] : [before, after];
		const start = (split ? current.end : prior.end) + 1;
		// Inserting photos puts other blocks between the split's head and tail.
		const destination =
			split &&
			summary.structural.find(
				(change) =>
					change.type === "block-split" &&
					change.blockId === current.id,
			);
		const next =
			destination && destination.type === "block-split"
				? after.blocks.get(destination.newBlockId)
				: [...source.blocks.values()].find(
						(other) => other.start === start,
					);
		const moved = split
			? before.text.slice(prior.start + splice.from, prior.end)
			: after.text.slice(current.start + splice.from, current.end);
		if (
			!next ||
			next.start < start ||
			target.blocks.has(next.id) ||
			source.text.slice(next.start, next.end) !== moved
		)
			continue;
		// the block and the moved text form one range whose only change is the newline between them
		if (split) block.newEnd = next.end;
		else block.oldEnd = next.end;
		block.splices = undefined;
	}
	// blocks holding the input keep their place, a block moved past them becomes a deletion and an insertion
	const kept = blocks.filter(
		({ oldStart, oldEnd }) =>
			(oldStart <= input.start && input.start <= oldEnd) ||
			(oldStart <= input.end && input.end <= oldEnd),
	);
	const splices: TextSplice[] = [];
	let oldStart = 0;
	let newStart = 0;
	function append(change: TextSplice) {
		const last = splices[splices.length - 1];
		// a prepended block and a prefix in the old first block share an offset
		if (last && last.from === change.from && last.from === last.to)
			splices[splices.length - 1] = {
				...change,
				insertLength: last.insertLength + change.insertLength,
			};
		else splices.push(change);
	}
	function appendRange(
		oldEnd: number,
		newEnd: number,
		edits?: readonly TextSplice[],
	) {
		if (edits?.length) {
			for (const { from, to, insertLength } of edits)
				append({
					from: oldStart + from,
					to: oldStart + to,
					insertLength,
				});
		} else {
			const oldText = before.text.slice(oldStart, oldEnd);
			const newText = after.text.slice(newStart, newEnd);
			if (oldText !== newText)
				append(getTextDifference(oldText, newText, oldStart));
		}
		oldStart = oldEnd;
		newStart = newEnd;
	}
	for (const block of blocks) {
		if (
			block.oldStart < oldStart ||
			kept.some(
				(other) =>
					block.oldStart < other.oldStart !==
					block.newStart < other.newStart,
			)
		)
			continue;
		appendRange(block.oldStart, block.newStart);
		appendRange(block.oldEnd, block.newEnd, block.splices);
	}
	appendRange(before.text.length, after.text.length);
	return splices;
}

// the core clamp stops at a deletion's end, before any new block inserted at that offset
function mapOffset(splices: TextSplice[], offset: number, assoc: -1 | 1) {
	const mapped = mapOffsetThroughSplices(splices, offset, assoc);
	if (assoc === 1 && splices.length > 1) {
		const next = splices.find(
			(splice, index) =>
				splice.from === offset && splices[index - 1]?.to === offset,
		);
		if (next) return mapped + next.insertLength;
	}
	return mapped;
}

// split a stale replacement around text another writer inserted meanwhile
function rebase(
	edits: TextSplice[],
	concurrent: TextSplice[],
	priority: -1 | 1,
) {
	const mapped: TextSplice[] = [];
	const remove = (from: number, to: number) => {
		mapped.push({
			from: mapOffset(concurrent, from, 1),
			to: mapOffset(concurrent, to, -1),
			insertLength: 0,
		});
	};
	for (const edit of edits) {
		let start = edit.from;
		let insertion = mapOffset(concurrent, start, priority);
		for (const splice of concurrent) {
			if (splice.to <= start) continue;
			if (splice.from < edit.from)
				insertion = mapOffset(concurrent, splice.from, 1);
			if (splice.from >= edit.to) break;
			if (start < splice.from) remove(start, splice.from);
			start = splice.to;
		}
		if (start < edit.to) remove(start, edit.to);
		if (!edit.insertLength) continue;
		const index = mapped.findIndex(
			(op) => op.from === insertion && !op.insertLength,
		);
		const deletion = mapped[index];
		if (deletion)
			mapped[index] = { ...deletion, insertLength: edit.insertLength };
		else
			mapped.push({
				from: insertion,
				to: insertion,
				insertLength: edit.insertLength,
			});
	}
	return mapped.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** Text changes sent to the view but not rendered yet. Native input made against an older frame maps through them (C2). */
export class PendingChanges {
	private pending: PendingChange[] = [];

	record(
		revision: number,
		before: Projection,
		after: Projection,
		summary?: ChangeSummary,
	) {
		// Photos and inline atoms share one projected character. Keep identity changes and same-width splices.
		const images = new Map(
			after.images.map((image) => [image.id, image.src]),
		);
		const replaced = before.images.filter(
			(image) => images.get(image.id) !== image.src,
		);
		if (
			!replaced.length &&
			before.text === after.text &&
			!summary?.structural.length &&
			!summary?.blockText.some(({ splices }) => splices.length)
		)
			return;
		this.pending.push({
			revision,
			plan: (input) => {
				const splices = summary
					? getSplices(before, after, summary, input)
					: [getTextDifference(before.text, after.text)];
				for (const { start } of replaced) {
					if (
						!splices.some(
							({ from, to }) => from <= start && start < to,
						)
					) {
						splices.push({
							from: start,
							to: start + 1,
							insertLength: 1,
						});
					}
				}
				return splices.sort((a, b) => a.from - b.from);
			},
			structural:
				replaced.length > 0 || Boolean(summary?.structural.length),
		});
	}

	recordPaste(revision: number, range: NativeRange, caret: number) {
		this.pending.push({
			revision,
			plan: () => [
				{
					from: range.start,
					to: range.end,
					insertLength: caret - range.start,
				},
			],
			structural: false,
		});
	}

	// record each CRLF separately since native ranges count both units until the next render
	normalizeLineBreaks(revision: number, start: number, text: string) {
		if (!text.includes("\r")) return text;
		const splices: TextSplice[] = [];
		const normalized = text.replace(
			/\r\n?/g,
			(separator, index: number) => {
				if (separator.length === 2) {
					const from = start + index;
					splices.push({ from, to: from + 1, insertLength: 0 });
				}
				return "\n";
			},
		);
		if (splices.length)
			this.pending.push({
				revision,
				plan: () => splices,
				structural: false,
			});
		return normalized;
	}

	rendered(revision: number) {
		this.pending = this.pending.filter(
			(change) => change.revision > revision,
		);
	}

	map(range: NativeRange): NativeRange;
	map(range: NativeRange, mode: "replace"): NativeRange | null;
	map(range: NativeRange, mode?: "replace"): NativeRange | null {
		let { start, end } = range;
		for (const change of this.pending) {
			const { typingEnd } = change;
			const splices = change.splices ?? change.plan({ start, end });
			// A photo replaces a contiguous range. Never include unseen edits in it.
			if (
				mode === "replace" &&
				splices.some(({ from, to }) => start < to && from < end)
			)
				return null;
			start = mapOffset(
				splices,
				start,
				start === typingEnd && start === end ? -1 : 1,
			);
			end = Math.max(start, mapOffset(splices, end, -1));
		}
		return { start, end };
	}

	/** The replacement as splices against the current text, right to left so each applies without shifting the next, and whether it touches text another writer moved to an unknown place. */
	mapEdit(range: NativeRange, insertLength: number) {
		let edits = [{ from: range.start, to: range.end, insertLength }];
		let ambiguous = false;
		for (const change of this.pending) {
			const splices = (change.splices ??= change.plan({
				start: edits[0]?.from ?? range.start,
				end: edits.at(-1)?.to ?? range.end,
			}));
			ambiguous ||=
				change.structural &&
				edits.some((edit) =>
					splices.some(
						(splice) =>
							splice.to > splice.from &&
							edit.from < splice.to &&
							splice.from < edit.to,
					),
				);
			const typing = edits.find((edit) => edit.insertLength > 0);
			const continued = typing && typing.from === change.typingEnd;
			change.splices = rebase(splices, edits, continued ? 1 : -1);
			change.typingEnd = typing && typing.from + typing.insertLength;
			edits = rebase(edits, splices, continued ? -1 : 1);
		}
		return { edits: edits.reverse(), ambiguous };
	}
}
