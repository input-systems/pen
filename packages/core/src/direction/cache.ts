import type { BlockDirection } from "./firstStrong";

export type DirectionCache = {
	get(
		blockId: string,
		revision: number,
		facetKey?: string | number,
	): BlockDirection | undefined;
	set(
		blockId: string,
		revision: number,
		direction: BlockDirection,
		facetKey?: string | number,
	): void;
	invalidate(blockId: string): void;
	clear(): void;
};

/**
 * DIR1 cache: one entry per blockId, keyed against the block's revision
 * (`editor.getBlockRevision`, bumped for every commit that names the block,
 * before any commit listener runs) and the facet key. A mismatch drops that
 * block. `invalidate` is the summary-driven path; `clear` is the facet-output
 * path. No editor hook.
 *
 * The entry holds no copy of the block's text: a text fingerprint kept a
 * second copy of every resolved block's text alive for the editor's lifetime.
 * Nor does it hold an object: the cache holds the one facet key its entries
 * were resolved under (a different key clears it, as the resolver does when
 * facet outputs change), and each entry is the number `revision * 2 + rtl`,
 * so a resolved document holds no per-block record (SCALE4).
 *
 * The cache keeps the `MAX_DIRECTION_ENTRIES` most recently used blocks: a
 * renderer re-resolves a block whenever it re-renders it, and the blocks it
 * re-renders without a revision change (selection and decoration updates)
 * are the working set around the user, not the whole document. A block that
 * fell out is resolved again from its text, which is the uncached path.
 */
export function createDirectionCache(): DirectionCache {
	const entries = new Map<string, number>();
	let entriesFacetKey: string | number = "";

	return {
		get(blockId, revision, facetKey = "") {
			const entry = entries.get(blockId);
			if (entry === undefined) {
				return undefined;
			}
			if (facetKey !== entriesFacetKey || Math.floor(entry / 2) !== revision) {
				entries.delete(blockId);
				return undefined;
			}
			// Most recently used last, so eviction drops the oldest entry.
			entries.delete(blockId);
			entries.set(blockId, entry);
			return entry % 2 === 1 ? "rtl" : "ltr";
		},
		set(blockId, revision, direction, facetKey = "") {
			if (facetKey !== entriesFacetKey) {
				entries.clear();
				entriesFacetKey = facetKey;
			}
			// A revision the encoding cannot hold exactly is not cached.
			if (!Number.isSafeInteger(revision) || revision < 0 || revision >= MAX_REVISION) {
				entries.delete(blockId);
				return;
			}
			entries.delete(blockId);
			entries.set(blockId, encode(revision, direction));
			if (entries.size > MAX_DIRECTION_ENTRIES) {
				entries.delete(entries.keys().next().value as string);
			}
		},
		invalidate(blockId) {
			entries.delete(blockId);
		},
		clear() {
			entries.clear();
		},
	};
}

/** The most blocks the cache holds (SCALE4). */
export const MAX_DIRECTION_ENTRIES = 1024;

/** Revisions below this encode exactly (`revision * 2 + 1` stays a safe integer). */
const MAX_REVISION = 2 ** 52;

function encode(revision: number, direction: BlockDirection): number {
	return revision * 2 + (direction === "rtl" ? 1 : 0);
}
