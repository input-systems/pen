import type {
	BlockSchema,
	CRDTAdapter,
	GridContentRuntime,
} from "@input/pen-types";
import type { TableGridExecutor } from "./tableGridExecutor";

/** The grid runtime core hands to the apply pipeline (API9); `tableGrid` implements it. */
export interface TableGridRuntime extends GridContentRuntime {
	create(adapter: CRDTAdapter): TableGridExecutor;
}

/**
 * The grid executor for a block definition, or null when the definition names
 * none (a host-defined `content: "table"` block without `grid: tableGrid`).
 * One executor per runtime per pipeline, created on first use.
 */
export function resolveGridExecutor(
	cache: Map<GridContentRuntime, TableGridExecutor>,
	adapter: CRDTAdapter,
	schema: Pick<BlockSchema, "grid"> | null | undefined,
): TableGridExecutor | null {
	const runtime = schema?.grid as TableGridRuntime | undefined;
	if (!runtime?.create) return null;
	let executor = cache.get(runtime);
	if (!executor) {
		executor = runtime.create(adapter);
		cache.set(runtime, executor);
	}
	return executor;
}
