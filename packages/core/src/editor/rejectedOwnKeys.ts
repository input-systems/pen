const REJECTED_OWN_PROP_KEYS = new Set([
	"__proto__",
	"constructor",
	"prototype",
]);

/** The objects a walk has visited; a caller may pass a WeakSet it keeps. */
type VisitedObjects = Pick<WeakSet<object>, "has" | "add">;

/**
 * Every `__proto__`, `constructor`, or `prototype` own key at any depth, in
 * visit order, each object visited once (a cycle or a shared object is read
 * once). Validate runs this for every op of every apply, so the walk appends
 * into one array instead of allocating and spreading one per level.
 */
export function rejectedOwnPropKeys(
	value: unknown,
	// A plain Set: the walk holds it only for this call, and a WeakSet's
	// ephemeron table costs several times more to fill and to collect, once
	// per op of every apply.
	seen: VisitedObjects = new Set<object>(),
): string[] {
	const found: string[] = [];
	collectRejectedOwnPropKeys(value, seen, found);
	return found;
}

function collectRejectedOwnPropKeys(
	value: unknown,
	seen: VisitedObjects,
	found: string[],
): void {
	if (value === null || typeof value !== "object") {
		return;
	}
	if (seen.has(value)) {
		return;
	}
	seen.add(value);

	if (Array.isArray(value)) {
		for (const item of value) {
			collectRejectedOwnPropKeys(item, seen, found);
		}
		return;
	}

	const record = value as Record<string, unknown>;
	for (const key of Object.keys(record)) {
		if (REJECTED_OWN_PROP_KEYS.has(key)) {
			found.push(key);
			continue;
		}
		collectRejectedOwnPropKeys(record[key], seen, found);
	}
}
