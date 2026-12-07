import type {
	DocumentOp,
	InsertBlockOp,
	DeleteBlockOp,
	MoveBlockOp,
	Position,
	SetPropsOp,
	StructuralOriginTag,
	TableColumnSchema,
} from "@input/pen-types";
import { STRUCTURAL_ORIGIN_META_KEY } from "@input/pen-yjs";
import { resolveRuntimeContentType } from "../schema/contentType";
import {
	type CRDTUnknownMap,
	getArrayProp,
	getMapProp,
	getTableContent,
} from "./crdtShapes";
import type { ApplyPipelineDocumentAccess } from "./applyPipelineContext";
import {
	clearTableState,
	getPreservedInlineDeltas,
} from "./applyInlineAndMetaOps";
import {
	emitGridRuntimeMissing,
	getMutableBlockMap,
	getOrCreateMapProp,
	getOrCreateStringArrayProp,
	getTextContent,
	gridForBlock,
	removeBlockIdFromAllChildren,
	removeBlockIdFromBlockOrder,
	resolvePosition,
} from "./applySharedHelpers";

import { deepEqual } from "../schema/normalize";

type MutableMap = CRDTUnknownMap & { delete(key: string): void };

/**
 * Root-order entries the open apply has placed but not yet written: a run of
 * consecutive positions that a chain of `insert-block` ops fills, each placed
 * `{ after }` the previous one (or `"last"` while the run ends the order).
 * The run is written as one `blockOrder` insert, so a bulk import stores one
 * CRDT item for N roots instead of N, and the commit's array delta, the pass
 * index, and the observers advance once (SCALE2). Text, mark, and meta writes
 * between the inserts read only their block's map, never the order; any
 * other op, and a root insert that does not continue the run, flushes it
 * first (`flushesBefore`, through the runner's guarded flush), and so does
 * normalization,
 * so every read of the order or the pass index sees the same entries as
 * op-by-op placement would have written.
 */
export class RootPlacementRun {
	private start = 0;
	private ids: string[] = [];

	constructor(private readonly pipeline: ApplyPipelineDocumentAccess) {}

	/**
	 * Whether the pending entries must be written before `op` executes: any
	 * op but text, mark, and meta writes, and a root insert that starts a new
	 * run. The runner flushes inside its own guard, so a failed write is
	 * reported as the run's and never blamed on `op`.
	 */
	flushesBefore(op: DocumentOp): boolean {
		if (this.ids.length === 0) return false;
		if (op.type === "insert-block" && isRootPosition(op.position)) {
			return !this.continues(op.position);
		}
		return (
			op.type !== "splice-text" &&
			op.type !== "format-text" &&
			op.type !== "set-meta"
		);
	}

	/** Places `blockId` at the root `position`, joining the run when it continues it. */
	place(blockId: string, position: Position): void {
		if (!this.continues(position)) {
			// Normally empty: the runner flushed before this op (`flushesBefore`).
			this.flush();
			this.start = resolvePosition(this.pipeline, position);
		}
		this.ids.push(blockId);
	}

	/**
	 * Writes the pending entries. They are cleared even when the write
	 * throws, so a failed run is reported once (by the caller) and never
	 * written twice; its blocks are left out of the order, as a failed
	 * op-by-op placement left its block.
	 */
	flush(): void {
		if (this.ids.length === 0) return;
		const ids = this.ids;
		this.ids = [];
		this.pipeline.mutableBlockOrder.insert(this.start, ids);
		this.pipeline._engine.noteRootInserted(this.start, ids);
	}

	/** The pending entries' count, for a diagnostic naming a failed write. */
	get pendingCount(): number {
		return this.ids.length;
	}

	/**
	 * Whether op-by-op placement would put the block right after the run.
	 * `{ after: last }` resolves to the first entry of `last`, which is the
	 * pending one only when the written order lists `last` nowhere else.
	 */
	private continues(position: Position): boolean {
		if (this.ids.length === 0) return false;
		if (position === "last") {
			return this.start === this.pipeline._doc.blockOrder.length;
		}
		if (typeof position !== "object" || !("after" in position)) return false;
		const last = this.ids[this.ids.length - 1]!;
		return (
			position.after === last &&
			!this.pipeline._engine.structure().isInRootOrder(last)
		);
	}
}

/**
 * Props an apply's `insert-block` ops did not write because they equal the
 * inserted type's default (normalization Rule 4 would delete them in the
 * same transaction). Rule 4 judges a prop against the block's final type,
 * so when a later op in the apply converts the block, the skipped values
 * are written back first, and the conversion sees what op-by-op writes
 * would have stored. Lives for one apply.
 */
export class SkippedDefaultProps {
	private readonly byBlock = new Map<string, Record<string, unknown>>();

	note(blockId: string, key: string, value: unknown): void {
		let props = this.byBlock.get(blockId);
		if (!props) {
			props = {};
			this.byBlock.set(blockId, props);
		}
		props[key] = value;
	}

	/** Starts a block id over: an insert reusing an id deleted earlier in the apply does not inherit its record. */
	forget(blockId: string): void {
		this.byBlock.delete(blockId);
	}

	/** Writes the block's skipped props, once, ahead of a type change. */
	restore(
		pipeline: ApplyPipelineDocumentAccess,
		blockId: string,
		blockMap: MutableMap,
	): void {
		const props = this.byBlock.get(blockId);
		if (!props) return;
		this.byBlock.delete(blockId);
		const propsMap = getOrCreateMapProp(pipeline, blockMap, "props");
		for (const [key, value] of Object.entries(props)) {
			if (propsMap.get(key) === undefined) propsMap.set(key, value);
		}
	}
}

function isSchemaDefault(
	schema: { propSchema?: Record<string, unknown> },
	key: string,
	value: unknown,
): boolean {
	const props = schema.propSchema;
	if (!props || !Object.prototype.hasOwnProperty.call(props, key)) return false;
	const defaultValue = (props[key] as { default?: unknown }).default;
	return defaultValue !== undefined && deepEqual(value, defaultValue);
}

function isRootPosition(position: Position): boolean {
	return typeof position !== "object" || !("parent" in position);
}

export function insertBlock(
	pipeline: ApplyPipelineDocumentAccess,
	op: InsertBlockOp,
	rootRun?: RootPlacementRun,
	skippedDefaults?: SkippedDefaultProps,
): string[] {
	skippedDefaults?.forget(op.blockId);
	const schema = pipeline._registry.resolve(op.blockType);
	if (!schema) return [];

	const contentType = resolveRuntimeContentType(schema);
	const blockMap = pipeline._adapter.initBlockMap(
		pipeline._crdtDoc,
		op.blockId,
		op.blockType,
		contentType,
	) as MutableMap;
	pipeline._engine.noteBlockChanged(op.blockId, blockMap);

	if (op.props && Object.keys(op.props).length > 0) {
		const propsMap = getOrCreateMapProp(pipeline, blockMap, "props");
		for (const [key, value] of Object.entries(op.props)) {
			// Normalization Rule 4 deletes a prop equal to its schema default in
			// this same transaction, so writing it would only leave a tombstone
			// per block. A later op in the apply may still change the type;
			// `skippedDefaults` writes the value back before it does.
			if (skippedDefaults && isSchemaDefault(schema, key, value)) {
				skippedDefaults.note(op.blockId, key, value);
				continue;
			}
			propsMap.set(key, value);
		}
	}

	if ((schema as { content: unknown }).content === "subdocument") {
		const propsMap = getOrCreateMapProp(pipeline, blockMap, "props");
		const subdocument = blockMap.get("subdocument") as
			| { guid?: unknown }
			| undefined;
		if (
			subdocument &&
			typeof subdocument === "object" &&
			typeof subdocument.guid === "string"
		) {
			propsMap.set("subdocumentGuid", subdocument.guid);
		}
	}

	if (rootRun && isRootPosition(op.position)) {
		rootRun.place(op.blockId, op.position);
	} else {
		placeBlockId(pipeline, op.blockId, op.position);
	}

	return [op.blockId];
}

export function deleteBlock(
	pipeline: ApplyPipelineDocumentAccess,
	op: DeleteBlockOp,
): string[] {
	const descendants = childrenArrayDescendants(pipeline, op.blockId);
	pipeline.mutableBlocks.delete(op.blockId);
	pipeline._engine.noteBlockChanged(op.blockId, undefined);
	// A `children` array lives inside its container's block map, so deleting
	// the container drops every entry for its children: their block maps
	// would survive in no array, rendered nowhere. They go with it. `parentId`
	// children sit in `blockOrder` and are promoted by normalization instead.
	for (const descendantId of descendants) {
		pipeline.mutableBlocks.delete(descendantId);
		pipeline._engine.noteBlockChanged(descendantId, undefined);
	}
	removeBlockIdFromBlockOrder(pipeline, op.blockId);
	removeBlockIdFromAllChildren(pipeline, op.blockId);

	return [op.blockId];
}

/** Every block under `blockId` through `children` arrays, at any depth. */
function childrenArrayDescendants(
	pipeline: ApplyPipelineDocumentAccess,
	blockId: string,
): string[] {
	const descendants: string[] = [];
	const seen = new Set<string>([blockId]);
	const visit = (parentId: string): void => {
		const parentMap = getMutableBlockMap(pipeline, parentId);
		const children = parentMap ? getArrayProp<string>(parentMap, "children") : null;
		if (!children) return;
		for (let i = 0; i < children.length; i++) {
			const childId = children.get(i);
			if (seen.has(childId)) continue;
			seen.add(childId);
			descendants.push(childId);
			visit(childId);
		}
	};
	visit(blockId);
	return descendants;
}

export function moveBlock(
	pipeline: ApplyPipelineDocumentAccess,
	op: MoveBlockOp,
): string[] {
	removeBlockIdFromBlockOrder(pipeline, op.blockId, true);
	removeBlockIdFromAllChildren(pipeline, op.blockId);

	placeBlockId(pipeline, op.blockId, op.position);

	return [op.blockId];
}

/** Inserts `blockId` at `position`: a parent's `children`, or the root order. */
function placeBlockId(
	pipeline: ApplyPipelineDocumentAccess,
	blockId: string,
	position: Position,
): void {
	if (typeof position === "object" && "parent" in position) {
		const parentMap = getMutableBlockMap(pipeline, position.parent);
		if (parentMap) {
			const children = getOrCreateStringArrayProp(
				pipeline,
				parentMap,
				"children",
			);
			const idx = Math.min(position.index, children.length);
			children.insert(idx, [blockId]);
			pipeline._engine.noteBlockChanged(position.parent, parentMap);
		}
	} else {
		const idx = resolvePosition(pipeline, position);
		pipeline.mutableBlockOrder.insert(idx, [blockId]);
		pipeline._engine.noteRootInserted(idx, [blockId]);
	}
}

function convertBlock(
	pipeline: ApplyPipelineDocumentAccess,
	blockId: string,
	newType: string,
	newProps: Record<string, unknown> | undefined,
	skippedDefaults: SkippedDefaultProps | undefined,
): string[] {
	const blockMap = getMutableBlockMap(pipeline, blockId);
	if (!blockMap) return [];

	const oldType = blockMap.get("type") as string;
	const oldSchema = pipeline._registry.resolve(oldType);
	const newSchema = pipeline._registry.resolve(newType);
	if (!newSchema) return [];

	skippedDefaults?.restore(pipeline, blockId, blockMap);
	blockMap.set("type", newType);

	const propsMap = getMapProp(blockMap, "props");
	if (propsMap) {
		const mutablePropsMap = propsMap as MutableMap;
		const newPropKeys = new Set(Object.keys(newSchema.propSchema ?? {}));
		for (const key of [...(mutablePropsMap.keys?.() ?? [])]) {
			if (!newPropKeys.has(key)) {
				mutablePropsMap.delete(key);
			}
		}
	}

	if (newProps) {
		const props = getOrCreateMapProp(pipeline, blockMap, "props");
		for (const [key, value] of Object.entries(newProps)) {
			props.set(key, value);
		}
	}

	const oldContent = oldSchema?.content;
	const newContent = newSchema.content;
	const preservedInlineDeltas =
		oldContent === "inline"
			? getPreservedInlineDeltas(getTextContent(pipeline, blockMap))
			: [];

	if (oldContent === "inline" && newContent !== "inline") {
		if (
			newContent === "none" ||
			newContent === "table" ||
			Array.isArray(newContent)
		) {
			blockMap.delete("content");
		}
	} else if (oldContent !== "inline" && newContent === "inline") {
		const ytext = pipeline._adapter.createText();
		blockMap.set("content", ytext);
	}

	const targetContent = resolveRuntimeContentType(newSchema);
	if (targetContent === "table") {
		blockMap.delete("tableColumns");
	} else {
		clearTableState(blockMap);
	}

	if (targetContent === "table" && !getTableContent(blockMap)) {
		const grid = pipeline._gridFor(newSchema);
		if (grid) {
			grid.seedTableBlock(blockMap, {
				rowCount: 2,
				colCount: 2,
				preservedInlineDeltas,
			});
		} else {
			emitGridRuntimeMissing(pipeline, blockId, newType);
		}
	}

	return [blockId];
}

function applyLayoutReplacement(
	pipeline: ApplyPipelineDocumentAccess,
	blockMap: MutableMap,
	layout: unknown,
): void {
	if (layout === null) {
		blockMap.delete("layout");
		return;
	}
	if (
		layout === undefined ||
		typeof layout !== "object" ||
		Array.isArray(layout)
	) {
		return;
	}
	const layoutMap = getOrCreateMapProp(pipeline, blockMap, "layout");
	const next = layout as Record<string, unknown>;
	for (const key of [...(layoutMap.keys?.() ?? [])]) {
		if (!(key in next)) {
			layoutMap.delete(key);
		}
	}
	for (const [key, value] of Object.entries(next)) {
		if (value === undefined || value === null) {
			layoutMap.delete(key);
		} else {
			layoutMap.set(key, value);
		}
	}
}

export function setProps(
	pipeline: ApplyPipelineDocumentAccess,
	op: SetPropsOp,
	skippedDefaults?: SkippedDefaultProps,
): string[] {
	const blockMap = getMutableBlockMap(pipeline, op.blockId);
	if (!blockMap) return [];

	const nextType = op.props.type;
	const layout = op.props.layout;
	const columns = op.props.columns;
	const regular: Record<string, unknown | null> = {};
	for (const [key, value] of Object.entries(op.props)) {
		if (key === "type" || key === "layout" || key === "columns") {
			continue;
		}
		regular[key] = value;
	}

	if (typeof nextType === "string") {
		const newProps: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(regular)) {
			if (value !== undefined && value !== null) {
				newProps[key] = value;
			}
		}
		convertBlock(pipeline, op.blockId, nextType, newProps, skippedDefaults);
		const propsMap = getOrCreateMapProp(pipeline, blockMap, "props");
		for (const [key, value] of Object.entries(regular)) {
			if (value === null) {
				propsMap.delete(key);
			}
		}
	} else {
		const propsMap = getOrCreateMapProp(pipeline, blockMap, "props");
		for (const [key, value] of Object.entries(regular)) {
			if (value === undefined || value === null) {
				propsMap.delete(key);
			} else {
				propsMap.set(key, value);
			}
		}
	}

	if (layout !== undefined) {
		applyLayoutReplacement(pipeline, blockMap, layout);
	}

	if (columns !== undefined) {
		if (columns === null) {
			blockMap.delete("tableColumns");
		} else if (Array.isArray(columns)) {
			gridForBlock(pipeline, blockMap, op.blockId)?.setStructuredTableColumns(
				blockMap,
				columns as TableColumnSchema[],
			);
		}
	}

	return [op.blockId];
}

export function tagStructuralOrigin(
	pipeline: Pick<ApplyPipelineDocumentAccess, "_adapter" | "_crdtDoc">,
	structural: StructuralOriginTag,
): void {
	const raw = pipeline._adapter.raw?.(pipeline._crdtDoc) as
		| { _transaction?: { meta?: Map<unknown, unknown> } }
		| undefined;
	const txn = raw?._transaction;
	txn?.meta?.set(STRUCTURAL_ORIGIN_META_KEY, structural);
}
