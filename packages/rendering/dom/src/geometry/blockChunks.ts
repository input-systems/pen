import { DATA_ATTRS } from "../utils/dataAttributes";
import { isDomHTMLElement } from "../utils/domNodes";

/**
 * SCALE6: the vanilla tree wraps the root list in chunk wrappers that
 * stack in normal flow, so every block of a later chunk sits below every
 * block of an earlier one. Hit tests and vertical motion read only the chunks
 * near the point instead of every block's box; a read inside a chunk the
 * browser skips (content-visibility) would lay that chunk out. Null when the
 * blocks host holds anything but chunks (React, Vue, a container's children),
 * and callers walk every block as before.
 */
export function listDomBlockChunks(root: HTMLElement): HTMLElement[] | null {
	const first = root.querySelector(`[${DATA_ATTRS.blockChunk}]`);
	const host = first?.parentElement;
	if (!host || !root.contains(host)) return null;
	// A nested editor's chunks are not this root's: its own root sits between.
	const owner = host.closest(`[${DATA_ATTRS.editorRoot}]`);
	if (owner && owner !== root && root.contains(owner)) return null;
	const chunks: HTMLElement[] = [];
	for (const child of Array.from(host.children)) {
		if (
			!isDomHTMLElement(child) ||
			!child.hasAttribute(DATA_ATTRS.blockChunk)
		) {
			return null;
		}
		chunks.push(child);
	}
	return chunks;
}

/** Distance from `y` to a box's vertical extent; 0 inside it. */
export function verticalDistance(
	rect: Pick<DOMRect, "top" | "bottom">,
	y: number,
): number {
	if (y < rect.top) return rect.top - y;
	if (y > rect.bottom) return y - rect.bottom;
	return 0;
}

/**
 * The blocks a nearest-block search has to score (`pointAt`'s nearest edge,
 * the selection bridge's closest block): every block on an unchunked root; on
 * a chunked one, the chunks in order of distance from `y` until the next chunk
 * is farther than the closest block found, which is exact for the
 * distance-first score. In document order.
 */
export function nearestBlockCandidates(
	root: HTMLElement,
	y: number,
): HTMLElement[] {
	const chunks = listDomBlockChunks(root);
	if (!chunks) return listDomBlockElements(root);
	const ranked = chunks
		.map((chunk) => ({
			chunk,
			distance: verticalDistance(chunk.getBoundingClientRect(), y),
		}))
		.sort((left, right) => left.distance - right.distance);
	const candidates: HTMLElement[] = [];
	let best = Number.POSITIVE_INFINITY;
	for (const { chunk, distance } of ranked) {
		if (distance > best) break;
		for (const element of listDomBlockElements(chunk)) {
			candidates.push(element);
			best = Math.min(
				best,
				verticalDistance(element.getBoundingClientRect(), y),
			);
		}
	}
	// Score in document order, as the whole-root walk did.
	return candidates.sort((left, right) =>
		left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING
			? -1
			: 1,
	);
}

export function listDomBlockElements(root: HTMLElement): HTMLElement[] {
	return Array.from(
		root.querySelectorAll(`[${DATA_ATTRS.editorBlock}]`),
	).filter(isDomHTMLElement);
}
