import type {
	DiagnosticEvent,
	DocumentOp,
	OpOrigin,
	CRDTEvent,
	CRDTDocument,
	CRDTAdapter,
	PenDocument,
	SchemaRegistry,
	CRDTMap,
	CRDTArray,
	StructuralOriginTag,
	BlockSchema,
	GridContentRuntime,
} from "@input/pen-types";
import type { SchemaEngineImpl } from "../schema/normalize";
import {
	type ApplyCapture,
	type ApplyPipelineCRDTBlockMap,
	type ApplyPipelineInternal,
	type ApplyPipelineMutableAppStore,
	type ApplyPipelineMutableBlockStore,
	type ApplyPipelineMutableStringArray,
} from "./applyPipelineContext";
import type { EventEmitter } from "./events";
import type { SelectionAuthorityImpl } from "./selection";
import { resolveGridExecutor } from "./gridRuntime";
import type { TableGridExecutor } from "./tableGridExecutor";
import { applyInternal, transformOpsThroughHooks } from "./applyPipelineRunner";
import type { PipelinePhase } from "./pipelinePhases";

export class ApplyPipeline implements ApplyPipelineInternal {
	_doc: PenDocument;
	_crdtDoc: CRDTDocument;
	readonly _adapter: CRDTAdapter;
	readonly _registry: SchemaRegistry;
	readonly _grids = new Map<GridContentRuntime, TableGridExecutor>();
	_engine: SchemaEngineImpl;
	readonly _emitter: EventEmitter;
	readonly _selection: SelectionAuthorityImpl;
	_onDidApply: ((event: CRDTEvent) => void) | null = null;
	_applying = false;
	_applyTurnCount = 0;
	_applyStormEmitted = false;
	_suppressObserver = false;
	_unknownBlockTypesReported: Set<string> | undefined;
	_unknownScanPending = true;
	readonly _unknownTypeCandidates = new Set<string>();
	readonly _queue: {
		ops: DocumentOp[];
		origin: OpOrigin;
		structural?: StructuralOriginTag;
		capture?: ApplyCapture;
	}[] = [];
	readonly _applyBoundaryHooks: Array<
		(event: {
			phase: "before" | "after";
			ops: readonly DocumentOp[];
			origin: OpOrigin;
			applied: boolean;
		}) => void
	> = [];
	readonly _beforeApplyHooks: Array<{
		hook: (
			ops: DocumentOp[],
			options: { origin?: OpOrigin },
		) => DocumentOp[];
		priority: number;
		skipOrigins?: ReadonlySet<string>;
	}> = [];
	_finalBeforeApplyHook:
		| ((ops: DocumentOp[], options: { origin?: OpOrigin }) => DocumentOp[])
		| null = null;
	_resolveBeforeApplyHooks:
		| (() => ReadonlyArray<
				(
					ops: DocumentOp[],
					options: { origin?: OpOrigin },
				) => DocumentOp[]
		  >)
		| null = null;
	_recordPhase: ((phase: PipelinePhase) => void) | null = null;
	_captureSelectionBefore: (() => void) | null = null;
	_commitDiagnostics: DiagnosticEvent[] = [];

	/** API9: the grid executor the block definition names, or null. */
	_gridFor(
		schema: Pick<BlockSchema, "grid"> | null | undefined,
	): TableGridExecutor | null {
		return resolveGridExecutor(this._grids, this._adapter, schema);
	}

	get suppressObserver(): boolean {
		return this._suppressObserver;
	}

	get blocks(): ApplyPipelineCRDTBlockMap {
		return this._doc.blocks as ApplyPipelineCRDTBlockMap;
	}

	get mutableBlocks(): ApplyPipelineMutableBlockStore {
		return this._doc.blocks as unknown as ApplyPipelineMutableBlockStore;
	}

	get blockOrder(): CRDTArray<string> {
		return this._doc.blockOrder as CRDTArray<string>;
	}

	get mutableBlockOrder(): ApplyPipelineMutableStringArray {
		return this._doc
			.blockOrder as unknown as ApplyPipelineMutableStringArray;
	}

	get apps(): CRDTMap<CRDTMap<unknown>> {
		return this._doc.apps as CRDTMap<CRDTMap<unknown>>;
	}

	get mutableApps(): ApplyPipelineMutableAppStore {
		return this._doc.apps as unknown as ApplyPipelineMutableAppStore;
	}

	constructor(
		doc: PenDocument,
		crdtDoc: CRDTDocument,
		adapter: CRDTAdapter,
		registry: SchemaRegistry,
		engine: SchemaEngineImpl,
		emitter: EventEmitter,
		selection: SelectionAuthorityImpl,
	) {
		this._doc = doc;
		this._crdtDoc = crdtDoc;
		this._adapter = adapter;
		this._registry = registry;
		this._engine = engine;
		this._emitter = emitter;
		this._selection = selection;
	}

	/**
	 * Called after EditorImpl construction to wire circular refs. A rebind
	 * calls it with no arguments first, so its bookkeeping writes reach no host.
	 */
	_init(
		onDidApply?: (event: CRDTEvent) => void,
		resolveBeforeApplyHooks?: () => ReadonlyArray<
			(ops: DocumentOp[], options: { origin?: OpOrigin }) => DocumentOp[]
		>,
		recordPhase?: (phase: PipelinePhase) => void,
		captureSelectionBefore?: () => void,
	): void {
		this._onDidApply = onDidApply ?? null;
		this._resolveBeforeApplyHooks = resolveBeforeApplyHooks ?? null;
		this._recordPhase = recordPhase ?? null;
		this._captureSelectionBefore = captureSelectionBefore ?? null;
	}

	getBeforeApplyHooks(): ReadonlyArray<{
		hook: (
			ops: DocumentOp[],
			options: { origin?: OpOrigin },
		) => DocumentOp[];
		priority: number;
		skipOrigins?: ReadonlySet<string>;
	}> {
		return this._beforeApplyHooks;
	}

	addBeforeApplyHook(
		hook: (
			ops: DocumentOp[],
			options: { origin?: OpOrigin },
		) => DocumentOp[],
		priority: number,
		skipOrigins?: readonly string[],
	): () => void {
		const entry =
			skipOrigins && skipOrigins.length > 0
				? { hook, priority, skipOrigins: new Set(skipOrigins) }
				: { hook, priority };
		this._beforeApplyHooks.push(entry);
		this._beforeApplyHooks.sort((a, b) => a.priority - b.priority);
		return () => {
			const idx = this._beforeApplyHooks.indexOf(entry);
			if (idx >= 0) this._beforeApplyHooks.splice(idx, 1);
		};
	}

	addApplyBoundaryHook(
		hook: (event: {
			phase: "before" | "after";
			ops: readonly DocumentOp[];
			origin: OpOrigin;
			applied: boolean;
		}) => void,
	): () => void {
		this._applyBoundaryHooks.push(hook);
		return () => {
			const idx = this._applyBoundaryHooks.indexOf(hook);
			if (idx >= 0) this._applyBoundaryHooks.splice(idx, 1);
		};
	}

	setFinalBeforeApplyHook(
		hook:
			| ((
					ops: DocumentOp[],
					options: { origin?: OpOrigin },
			  ) => DocumentOp[])
			| null,
	): void {
		this._finalBeforeApplyHook = hook;
	}

	takeCommitDiagnostics(): readonly DiagnosticEvent[] {
		const diagnostics = this._commitDiagnostics;
		this._commitDiagnostics = [];
		return diagnostics;
	}

	apply(
		ops: DocumentOp[],
		origin: OpOrigin,
		structural?: StructuralOriginTag,
		capture?: ApplyCapture,
	): void {
		applyInternal(this, ops, origin, structural, capture);
	}

	runBeforeApplyHooks(ops: DocumentOp[], origin: OpOrigin): DocumentOp[] {
		return transformOpsThroughHooks(this, ops, origin);
	}

	updateDocument(
		doc: PenDocument,
		crdtDoc: CRDTDocument,
		engine: SchemaEngineImpl,
	): void {
		this._doc = doc;
		this._crdtDoc = crdtDoc;
		this._engine = engine;
		this._unknownScanPending = true;
		this._unknownTypeCandidates.clear();
	}

	/**
	 * Blocks a commit this pipeline did not apply stored whole or retyped (a
	 * remote insert, an undo): the next apply checks their types (DUR3).
	 */
	noteExternalBlocks(blockIds: Iterable<string>): void {
		for (const blockId of blockIds) this._unknownTypeCandidates.add(blockId);
	}
}
