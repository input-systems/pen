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
			entries.set(blockId, encode(revision, direction));
		},
		invalidate(blockId) {
			entries.delete(blockId);
		},
		clear() {
			entries.clear();
		},
	};
}

/** Revisions below this encode exactly (`revision * 2 + 1` stays a safe integer). */
const MAX_REVISION = 2 ** 52;

function encode(revision: number, direction: BlockDirection): number {
	return revision * 2 + (direction === "rtl" ? 1 : 0);
}
