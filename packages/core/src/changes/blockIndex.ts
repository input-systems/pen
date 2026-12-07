import type { RawCommitDelta, YArrayDelta } from "@input/pen-yjs";

import { PositionedList } from "../editor/positionedList";
import { asMap, readStringArray, storedText } from "./readStored";
import { logicalLengthFromStored } from "./summaryBuilder";
import type { BlockTextChange, TextSplice } from "./types";

export interface BlockIndexSnapshot {
	readonly lengthById: ReadonlyMap<string, number>;
	readonly typeById: ReadonlyMap<string, string>;
	readonly parentById: ReadonlyMap<string, string | null>;
	readonly childrenByParentId: ReadonlyMap<string | null, readonly string[]>;
	readonly roots: readonly string[];
}

export interface BlockIndex {
	snapshot(): BlockIndexSnapshot;
	/**
	 * Advance block lengths for a commit that changed text only. Structural
	 * commits go through `applyStructure`, so the index still resolves its
	 * shape from storage rather than from summary replay.
	 */
	applyTextLengths(blockText: readonly BlockTextChange[]): void;
	/**
	 * Advance the index in place for a structural commit, in proportion to
	 * what it touched (SCALE2): the root order's delta is applied to the held
	 * roots, each touched `children` array is advanced by its delta or re-read
	 * with its owner, and `named` blocks have their text length re-read.
	 * Returns false, leaving the index to be replaced from the document, for a
	 * commit it cannot advance exactly: an id listed in more than one array
	 * entry (COL4), whose parent the full build resolves by visit order, or a
	 * delta that does not fit the held arrays.
	 */
	applyStructure(
		readBlock: StoredBlockReader,
		delta: RawCommitDelta,
		named: ReadonlySet<string>,
	): boolean;
	/** Whether the index lists the id in more than one array entry (COL4). */
	listedMoreThanOnce(blockId: string): boolean;
	/** The id's position in the held root order, or -1; O(1) while no id is listed twice. */
	rootIndexOf(blockId: string): number;
	/** Takes ownership of a freshly built snapshot; the caller must not keep it. */
	replace(snapshot: BlockIndexSnapshot): void;
}

/** Reads a block's stored map (`undefined` when none), once per id per commit. */
export type StoredBlockReader = (blockId: string) => unknown;

/** The clone the index holds; `snapshot()` hands it out read-only. */
interface OwnedBlockIndexSnapshot extends BlockIndexSnapshot {
	readonly lengthById: Map<string, number>;
	readonly typeById: Map<string, string>;
	readonly parentById: Map<string, string | null>;
	readonly childrenByParentId: Map<string | null, readonly string[]>;
	roots: readonly string[];
}

export function emptyBlockIndexSnapshot(): BlockIndexSnapshot {
	return {
		lengthById: new Map(),
		typeById: new Map(),
		parentById: new Map(),
		childrenByParentId: new Map([[null, []]]),
		roots: [],
	};
}

export function createBlockIndexSnapshot(input: {
	readonly roots: readonly string[];
	readonly lengthById?:
		| ReadonlyMap<string, number>
		| Readonly<Record<string, number>>;
	readonly typeById?:
		| ReadonlyMap<string, string>
		| Readonly<Record<string, string>>;
	readonly childrenByParentId?: ReadonlyMap<string | null, readonly string[]>;
}): BlockIndexSnapshot {
	const lengthById = toNumberMap(input.lengthById);
	const typeById = toStringMap(input.typeById);
	const childrenByParentId = new Map<string | null, readonly string[]>(
		input.childrenByParentId ?? [[null, input.roots]],
	);
	if (!childrenByParentId.has(null)) {
		childrenByParentId.set(null, input.roots);
	}
	const parentById = new Map<string, string | null>();
	for (const [parentId, children] of childrenByParentId) {
		for (const childId of children) {
			parentById.set(childId, parentId);
		}
	}
	const roots = [...(childrenByParentId.get(null) ?? input.roots)];
	return {
		lengthById,
		typeById,
		parentById,
		childrenByParentId,
		roots,
	};
}

export function createEmptyBlockIndex(): BlockIndex {
	return createBlockIndex(emptyBlockIndexSnapshot());
}

export function createBlockIndex(initial: BlockIndexSnapshot): BlockIndex {
	let current = cloneSnapshot(initial);
	/** Array entries per id, built on the first structural read after a replace. */
	let listings: Listings | null = null;
	const listingsOf = (): Listings => {
		listings ??= countListings(current);
		return listings;
	};
	/**
	 * Positions over the held root order itself, built on first lookup while
	 * no id is listed twice; the advance splices the order through it.
	 */
	let rootPositions: PositionedList | null = null;
	return {
		snapshot() {
			return current;
		},
		applyTextLengths(blockText) {
			for (const change of blockText) {
				const previous = current.lengthById.get(change.blockId) ?? 0;
				current.lengthById.set(
					change.blockId,
					lengthAfterSplices(previous, change.splices),
				);
			}
		},
		applyStructure(readBlock, delta, named) {
			const advanced = advanceStructure(
				current,
				listingsOf(),
				readBlock,
				delta,
				named,
				rootPositions,
			);
			// A refused advance may have moved some entries; the caller
			// replaces the whole index, and the counts are rebuilt from it.
			if (!advanced) {
				listings = null;
				rootPositions = null;
			}
			return advanced;
		},
		listedMoreThanOnce(blockId) {
			return listingsOf().multi.has(blockId);
		},
		rootIndexOf(blockId) {
			if (listingsOf().multi.size > 0) return current.roots.indexOf(blockId);
			rootPositions ??= PositionedList.of(current.roots as string[]);
			return rootPositions
				? rootPositions.indexOf(blockId)
				: current.roots.indexOf(blockId);
		},
		replace(snapshot) {
			// Fresh from createBlockIndexSnapshot, which already built new maps;
			// cloning again would copy every entry a second time.
			current = snapshot as OwnedBlockIndexSnapshot;
			listings = null;
			rootPositions = null;
		},
	};
}

/**
 * The ids listed in more than one entry across the root order and every
 * stored `children` array, with their entry counts. An id listed once is one
 * `parentById` holds (each listing sets it), so the index keeps no per-id
 * count for the common case (SCALE4). The incremental advance refuses while
 * any id is listed twice.
 */
interface Listings {
	readonly multi: ReadonlyMap<string, number>;
}

function countListings(snapshot: BlockIndexSnapshot): Listings {
	let entries = 0;
	for (const children of snapshot.childrenByParentId.values()) {
		entries += children.length;
	}
	// Each entry sets its id's parent, so as many entries as parents means
	// every id is listed once, and nothing needs counting.
	if (entries === snapshot.parentById.size) return NO_MULTI_LISTINGS;
	const seen = new Set<string>();
	const multi = new Map<string, number>();
	for (const children of snapshot.childrenByParentId.values()) {
		for (const childId of children) {
			if (!seen.has(childId)) seen.add(childId);
			else multi.set(childId, (multi.get(childId) ?? 1) + 1);
		}
	}
	return { multi };
}

const NO_MULTI_LISTINGS: Listings = { multi: new Map() };

type Entry = readonly [childId: string, parentId: string | null];

/**
 * The commit's array edits as entries removed and added, applied to a copy
 * of `pre`, or to `pre` itself when `inPlace` — through `positions` when it
 * holds `pre`. Null when an op runs past the held array, inserts a non-id,
 * or would list an id twice in `positions`.
 */
function applyArrayDelta(
	pre: readonly string[],
	delta: YArrayDelta,
	parentId: string | null,
	removed: Entry[],
	added: Entry[],
	inPlace = false,
	positions: PositionedList | null = null,
): string[] | null {
	const next = inPlace ? (pre as string[]) : pre.slice();
	if (positions) return applyThroughPositions(positions, delta, parentId, removed, added) ? next : null;
	let at = 0;
	for (const op of delta) {
		if (op.retain != null) {
			at += op.retain;
			if (at > next.length) return null;
		} else if (op.delete != null) {
			if (at + op.delete > next.length) return null;
			for (const childId of next.splice(at, op.delete)) {
				removed.push([childId, parentId]);
			}
		} else if (op.insert) {
			const ids: string[] = [];
			for (const value of op.insert) {
				if (typeof value !== "string") return null;
				ids.push(value);
				added.push([value, parentId]);
			}
			next.splice(at, 0, ...ids);
			at += ids.length;
		}
	}
	return next;
}

/**
 * The same edits through a positions list: every delete first, in
 * pre-commit indexes from the back, then the inserts in post-commit indexes,
 * so a move within the array never lists its block twice.
 */
function applyThroughPositions(
	positions: PositionedList,
	delta: YArrayDelta,
	parentId: string | null,
	removed: Entry[],
	added: Entry[],
): boolean {
	const deletes: [at: number, count: number][] = [];
	const inserts: [at: number, ids: string[]][] = [];
	let before = 0;
	let after = 0;
	for (const op of delta) {
		if (op.retain != null) {
			before += op.retain;
			after += op.retain;
			if (before > positions.length) return false;
		} else if (op.delete != null) {
			deletes.push([before, op.delete]);
			before += op.delete;
		} else if (op.insert) {
			const ids: string[] = [];
			for (const value of op.insert) {
				if (typeof value !== "string") return false;
				ids.push(value);
				added.push([value, parentId]);
			}
			inserts.push([after, ids]);
			after += ids.length;
		}
	}
	for (let k = deletes.length - 1; k >= 0; k -= 1) {
		const gone = positions.splice(deletes[k]![0], deletes[k]![1]);
		if (!gone) return false;
		for (const childId of gone) removed.push([childId, parentId]);
	}
	for (const [at, ids] of inserts) {
		if (!positions.splice(at, 0, ids)) return false;
	}
	return true;
}

function readLength(block: { get(key: string): unknown }): number {
	return logicalLengthFromStored(storedText(block.get("content")));
}

/** Block-map keys that change the block's type or replace its `children` array. */
function rereadsBlock(keys: ReadonlySet<string>): boolean {
	return keys.size === 0 || keys.has("type") || keys.has("children");
}

/**
 * The advance `applyStructure` documents. Every structure the full build
 * derives without regard to visit order — the type and length of each stored
 * block, each stored block's `children`, the length-0 entry of a listed id
 * with no block map, and each singly listed id's parent — is a function of the
 * arrays and maps the delta names, so only those are read.
 */
function advanceStructure(
	index: OwnedBlockIndexSnapshot,
	listings: Listings,
	readBlock: StoredBlockReader,
	delta: RawCommitDelta,
	named: ReadonlySet<string>,
	rootPositions: PositionedList | null,
): boolean {
	if (listings.multi.size > 0) return false;
	const removed: Entry[] = [];
	const added: Entry[] = [];

	if (delta.blockOrderDelta.length > 0) {
		// In place: the index owns its root order, and a refused advance
		// replaces the whole index, so a partly applied delta is never read.
		// A copy would cost the whole order on every root edit (SCALE2).
		const roots = applyArrayDelta(
			index.roots,
			delta.blockOrderDelta,
			null,
			removed,
			added,
			true,
			rootPositions,
		);
		if (!roots) return false;
		index.roots = roots;
		index.childrenByParentId.set(null, roots);
	}

	const reread = new Map<string, ReadonlySet<string>>();
	for (const [blockId, keys] of delta.blockMapChanges) {
		if (rereadsBlock(keys)) reread.set(blockId, keys);
	}
	for (const blockId of delta.arrivedChildArrays?.keys() ?? []) {
		if (!reread.has(blockId)) reread.set(blockId, new Set(["children"]));
	}
	for (const [parentId, arrayDelta] of delta.childArrayDeltas) {
		if (reread.has(parentId)) continue;
		const pre = index.childrenByParentId.get(parentId);
		const next = pre
			? applyArrayDelta(pre, arrayDelta, parentId, removed, added)
			: null;
		if (next) setChildren(index, parentId, next);
		else reread.set(parentId, new Set(["children"]));
	}

	const settle = new Set<string>();
	for (const [blockId, keys] of reread) {
		settle.add(blockId);
		const pre = index.childrenByParentId.get(blockId);
		for (const childId of pre ?? []) removed.push([childId, blockId]);
		const block = asMap(readBlock(blockId));
		if (!block) {
			index.childrenByParentId.delete(blockId);
			index.typeById.delete(blockId);
			continue;
		}
		const wasStored = index.typeById.has(blockId);
		const type = block.get("type");
		index.typeById.set(blockId, typeof type === "string" ? type : "");
		if (!wasStored || keys.size === 0 || named.has(blockId)) {
			index.lengthById.set(blockId, readLength(block));
		}
		const children = readStringArray(block.get("children"));
		setChildren(index, blockId, children);
		for (const childId of children) added.push([childId, blockId]);
	}

	// Every removal first, so a move within the commit never counts its
	// block twice.
	for (const [childId, parentId] of removed) {
		settle.add(childId);
		// No id is listed twice here, so a listed id is one with a parent.
		if (index.parentById.get(childId) !== parentId) return false;
		index.parentById.delete(childId);
	}
	for (const [childId, parentId] of added) {
		settle.add(childId);
		if (index.parentById.has(childId)) return false;
		index.parentById.set(childId, parentId);
	}

	// A listed id without a block map holds length 0; an id neither listed
	// nor stored leaves the index.
	for (const blockId of settle) {
		if (index.typeById.has(blockId)) continue;
		if (index.parentById.has(blockId)) index.lengthById.set(blockId, 0);
		else index.lengthById.delete(blockId);
	}
	for (const blockId of named) {
		if (reread.has(blockId) || !index.typeById.has(blockId)) continue;
		const block = asMap(readBlock(blockId));
		if (block) index.lengthById.set(blockId, readLength(block));
	}
	return true;
}

/** A block's children in the index; a block without any holds no entry. */
function setChildren(
	index: OwnedBlockIndexSnapshot,
	blockId: string,
	children: readonly string[],
): void {
	if (children.length > 0) index.childrenByParentId.set(blockId, children);
	else index.childrenByParentId.delete(blockId);
}

function lengthAfterSplices(
	length: number,
	splices: readonly TextSplice[],
): number {
	let next = length;
	for (const splice of splices) {
		next += splice.insertLength - (splice.to - splice.from);
	}
	return Math.max(0, next);
}

function cloneSnapshot(snapshot: BlockIndexSnapshot): OwnedBlockIndexSnapshot {
	const childrenByParentId = cloneChildren(snapshot.childrenByParentId);
	return {
		lengthById: new Map(snapshot.lengthById),
		typeById: new Map(snapshot.typeById),
		parentById: new Map(snapshot.parentById),
		childrenByParentId,
		roots: [...snapshot.roots],
	};
}

function cloneChildren(
	childrenByParentId: ReadonlyMap<string | null, readonly string[]>,
): Map<string | null, string[]> {
	const next = new Map<string | null, string[]>();
	for (const [parentId, children] of childrenByParentId) {
		next.set(parentId, [...children]);
	}
	return next;
}

function toNumberMap(
	value:
		| ReadonlyMap<string, number>
		| Readonly<Record<string, number>>
		| undefined,
): Map<string, number> {
	if (!value) return new Map();
	if (value instanceof Map) return new Map(value);
	return new Map(Object.entries(value));
}

function toStringMap(
	value:
		| ReadonlyMap<string, string>
		| Readonly<Record<string, string>>
		| undefined,
): Map<string, string> {
	if (!value) return new Map();
	if (value instanceof Map) return new Map(value);
	return new Map(Object.entries(value));
}
