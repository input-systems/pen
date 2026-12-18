import type {
	Editor,
	EditorInternals,
	CreateEditorOptions,
	PenEventMap,
	CRDTAdapter,
	CRDTDocument,
	CRDTEvent,
	PenDocument,
	SchemaRegistry,
	Awareness,
	DocumentSession,
	DocumentScope,
	DocumentProfile,
	DocumentOp,
	ApplyOptions,
	BeforeApplyHookOptions,
	OpOrigin,
	SelectionState,
	BlockHandle,
	Block,
	DocumentState,
	UndoManager,
	Unsubscribe,
	DecorationSet,
	EditorViewMode,
	ChangeSummary,
	Facet,
	FacetOutput,
	PipelinePhase,
	SelectionRecord,
	SelectionOrigin,
	SelectionWriteOptions,
	OpenTextStreamOptions,
	TextStreamWriter,
	EditorAnchors,
	SelectAllBehavior,
	DecorationUpdateScope,
} from "@input/pen-types";
import { generateId } from "@input/pen-types";
import { yjsAdapter } from "@input/pen-yjs";
import {
	resolveDocumentProfile,
	resolveEditorPreset,
} from "./resolveEditorOptions";
import { SchemaEngineImpl } from "../schema/normalize";
import { EventEmitter } from "./events";
import { ApplyPipeline } from "./apply";
import type { CRDTUnknownMap } from "./crdtShapes";
import { ExtensionManagerImpl } from "./extensionManager";
import { EditorAnchorsImpl } from "./anchors";
import { SelectionAuthorityImpl } from "./selection";
import { DocumentStateImpl } from "./documentState";
import {
	DecorationCollector,
	type DecorationRefresh,
	type DecorationTrigger,
} from "./decorationCollector";
import { emptyDecorationSet } from "./decorations";
import { createDocumentSession } from "./documentSession";

import { builtinCommandHandlers } from "../commands/builtin";
import { editorCommandProvider } from "../commands/install";
import { beforeApplyFacet } from "../facets/coreFacets";
import {
	assetProviderFacet,
	textStreamFacet,
} from "../facets/controllerFacets";
import { a11yLabelFacet } from "../facets/a11yFacets";
import {
	localeFacet,
	messagesFacet,
	resolveEnvironmentLocale,
} from "../facets/i18nFacets";
import { FacetRegistryImpl } from "../facets/registry";
import {
	getRawBlockMap,
	getEditorInternals,
	applyEditorOps,
	recordMutationGroupMetadata,
	loadEditorDocument,
	iterateBlocks,
	getEditorBlock,
	getFirstBlock,
	getLastBlock,
	getBlockCount,
	getEditorBlockRevision,
	destroyEditor,
} from "./editorApiHelpers";
import {
	createEmptyBlockIndex,
	type StoredBlockReader,
} from "../changes/blockIndex";
import { snapshotSelectionRecord } from "./commitEvent";
import { createRejectedTextStreamWriter } from "./rejectedTextStreamWriter";
import {
	createPenDocumentForEditor,
	installProfilePolicyHook,
	enforceDocumentProfileBoundary,
	refreshCoreSlots,
	attachEditorSession,
	bindEditorScope,
	persistEditorDocumentProfile,
	rebindActiveScope,
	refreshUndoManager,
	activateEditorExtensions,
	queueExtensionLifecycle,
	ensureInitialParagraph,
	createCommitEvent,
	dispatchCRDTEvent,
	syncDocumentProfileFromStorage,
	wireEditorObservation,
	teardownEditorObservation,
} from "./editorLifecycle";
import { NOOP_UNDO } from "./undoManager";
import {
	replaceEditorSelection,
	deleteEditorSelection,
} from "./editorSelectionMutations";
import type {
	DocumentCommitEvent,
	EditorImplInternal,
} from "./editorImplContext";
import { runPendingEmptyBlockMigrations } from "../migrations/runPendingEmptyBlockMigrations";
import { createTextSelection } from "../selection/helpers";
import {
	buildTransitionSnapshot,
	fromTransitionSelection,
	toTransitionSelection,
} from "../commands/helpers";
import { escalateSelectAll } from "../selection/transitions";


class EditorImpl implements Editor {
	private readonly _adapter: CRDTAdapter;
	private readonly _registry: SchemaRegistry;
	private _engine: SchemaEngineImpl;
	private readonly _extensions: ExtensionManagerImpl;
	private _selection: SelectionAuthorityImpl;
	private _anchors: EditorAnchorsImpl;
	private readonly _emitter: EventEmitter;
	private _pipeline: ApplyPipeline;
	private _documentState: DocumentStateImpl;
	private _doc!: PenDocument;
	private _crdtDoc!: CRDTDocument;
	private _documentSession: DocumentSession | null = null;
	private _documentScope!: DocumentScope;
	private _releaseSession: Unsubscribe | null = null;
	private _unsubObserve: Unsubscribe | null = null;
	private _awareness: Awareness | null = null;
	private readonly _slots = new Map<string, unknown>();
	private _clientId: number;
	private _documentProfile: DocumentProfile;
	private readonly _explicitEditorViewMode: EditorViewMode | null;
	private _editorViewMode: EditorViewMode;
	private _commitId = 0;
	private _pendingSummary: ChangeSummary | null = null;
	private _deferredCRDTEvent: CRDTEvent | null = null;
	private _lastChangeSummary: ChangeSummary | null = null;
	private _blockIndex = createEmptyBlockIndex();
	private _unsubSummary: Unsubscribe | null = null;
	private _storedBlocks: StoredBlockReader | null = null;
	private readonly _blockRevisions = new Map<string, number>();
	private _decorations: DecorationSet;
	private readonly _decorationCollector: DecorationCollector;
	private readonly _viewId = generateId();
	private _extensionLifecycle: Promise<void> = Promise.resolve();
	private readonly _facetRegistry: FacetRegistryImpl;
	private _slotDeprecationWarned = new Set<string>();
	private _isDestroyed = false;
	private readonly _pipelinePhaseListeners: Array<
		(phase: PipelinePhase) => void
	> = [];
	private readonly _eventDeprecationWarned = new Set<string>();
	private _selectionBeforeRecord: SelectionRecord | null = null;

	private get _impl(): EditorImplInternal {
		return this as unknown as EditorImplInternal;
	}

	readonly undoManager: UndoManager;

	constructor(options: CreateEditorOptions, session: DocumentSession) {
		this._explicitEditorViewMode = options.editorViewMode ?? null;
		this._adapter = session.adapter;
		bindEditorScope(this._impl, session, options.documentScopeId);
		this._documentProfile = resolveDocumentProfile(
			this._adapter,
			this._crdtDoc,
			options.documentProfile,
		);
		const { schema, extensions } = resolveEditorPreset(
			options,
			this._documentProfile,
		);
		this._registry = schema;
		this._editorViewMode =
			this._explicitEditorViewMode ?? this._documentProfile;
		this._clientId = this._adapter.getClientId(this._crdtDoc);

		this._emitter = new EventEmitter();
		this._engine = new SchemaEngineImpl(
			this._registry,
			this._doc,
			this._crdtDoc,
		);
		this._anchors = new EditorAnchorsImpl(this._crdtDoc, {
			adapter: this._adapter,
			emit: (event) => {
				this._emitter.emit("diagnostic", event);
			},
			commitId: () => this._commitId,
		});
		this._selection = new SelectionAuthorityImpl(
			this._doc,
			this._crdtDoc,
			this._registry,
			this._emitter,
			this._anchors,
		);
		this._pipeline = new ApplyPipeline(
			this._doc,
			this._crdtDoc,
			this._adapter,
			this._registry,
			this._engine,
			this._emitter,
			this._selection,
		);
		this._documentState = new DocumentStateImpl(
			this._doc,
			this._crdtDoc,
			this._registry,
			this._documentProfile,
		);

		this._extensions = new ExtensionManagerImpl(this._emitter);
		for (const ext of extensions) {
			this._extensions.register(ext);
		}
		const resolvedLocale = options.locale ?? resolveEnvironmentLocale();
		const providers = [
			localeFacet.of(
				resolvedLocale,
				options.locale != null ? "highest" : "lowest",
			),
		];
		if (options.messages) {
			providers.push(messagesFacet.of(options.messages, "highest"));
		}
		if (options.a11yLabel != null) {
			providers.push(a11yLabelFacet.of(options.a11yLabel, "highest"));
		}
		if (options.assets) {
			providers.push(assetProviderFacet.of(options.assets, "highest"));
		}
		this._facetRegistry = new FacetRegistryImpl({
			editor: this,
			extensions,
			providers: [
				...providers,
				editorCommandProvider(this),
				...builtinCommandHandlers(),
			],
		});
		this._installProfilePolicyHook();

		this.undoManager = NOOP_UNDO;
		this._decorations = emptyDecorationSet();
		this._decorationCollector = new DecorationCollector(this, (event) =>
			this._emitter.emit("diagnostic", event),
		);
		this._refreshCoreSlots();

		// Constructing a document is not a change to one, so none of the three
		// writes below may produce a commit: a host cannot subscribe before the
		// constructor returns, and a commit nobody observes still consumes the
		// id its first apply should get (OB6). They land before the pipeline's
		// dispatch callback and the observer are wired, which is what keeps
		// them silent.
		//
		// Migrations run before the profile write: persisting refreshes the
		// format stamp, which would hide a stamp-2 document from the migration
		// check. The initial paragraph still goes through apply for validation
		// and normalization; the profile policy hook reaches it through the
		// pipeline's pre-init hook fallback.
		runPendingEmptyBlockMigrations(this);
		persistEditorDocumentProfile(this._impl);
		this._ensureInitialParagraph();
		// Silent writes skip the dispatch that normally refreshes these indexes.
		this._documentState.updateDocument(
			this._doc,
			this._crdtDoc,
			this._documentProfile,
		);
		this._facetRegistry.markReady();

		this._pipeline._init(
			(event) => {
				this._dispatchCRDTEvent(event);
			},
			() => this._resolveBeforeApplyHooks(),
			(phase) => this._recordPipelinePhase(phase),
			() => this._captureSelectionBeforeForCommit(),
		);
		// Attach only after preset, schema and facet initialization can no longer fail.
		attachEditorSession(this._impl, session);
		this._wireObservation();
		this._extensionLifecycle = this._activateExtensions();

		this._engine.normalizeAll();
		this._refreshDecorations();
		this._selection.bindEditor(this);
	}

	// ── Public API ───────────────────────────────────────────

	get clientId(): number {
		return this._clientId;
	}

	get documentScope(): DocumentScope {
		return this._documentScope;
	}

	get documentProfile(): DocumentProfile {
		return this._documentProfile;
	}

	get editorViewMode(): EditorViewMode {
		return this._editorViewMode;
	}

	get schema(): SchemaRegistry {
		return this._registry;
	}

	get selection(): SelectionState {
		return this._selection.getSelection();
	}

	get anchors(): EditorAnchors {
		return this._anchors;
	}

	get selectionRecord(): SelectionRecord {
		return this._selection.record;
	}

	get documentState(): DocumentState {
		return this._documentState;
	}

	private _getRawBlockMap(blockId: string): CRDTUnknownMap | null {
		return getRawBlockMap(this._impl, blockId);
	}

	get internals(): EditorInternals {
		return getEditorInternals(this._impl);
	}

	get lastChangeSummary(): ChangeSummary | null {
		return this._lastChangeSummary;
	}

	// ── Mutations ────────────────────────────────────────────

	apply(ops: DocumentOp[], options?: ApplyOptions): void {
		applyEditorOps(this._impl, ops, options);
	}

	openTextStream(
		target: { blockId: string },
		options: OpenTextStreamOptions,
	): TextStreamWriter {
		const openStream = this.facet(textStreamFacet);
		if (!openStream) {
			this._emitter.emit("diagnostic", {
				code: "text-stream-unavailable",
				level: "warn",
				source: "core",
				message:
					"openTextStream: no text stream is installed, so the stream was rejected",
				remediation:
					"Add textStreamExtension() from @input/pen-core to the editor's extensions, or use aiPreset() from @input/pen",
				blockId: target.blockId,
			});
			return createRejectedTextStreamWriter({
				blockId: target.blockId,
				offset: this.getBlock(target.blockId)?.length() ?? 0,
			});
		}
		return openStream(this, target, options, {
			runBeforeApplyHooks: (ops, origin) =>
				this._pipeline.runBeforeApplyHooks(ops, origin),
			deferBlock: (blockId) => {
				this._engine.deferBlock(blockId);
			},
			undeferBlock: (blockId) => {
				this._engine.undeferBlock(blockId);
			},
		});
	}

	private _recordMutationGroupMetadata(
		origin: OpOrigin,
		groupId: string | undefined,
	): void {
		recordMutationGroupMetadata(this._impl, origin, groupId);
	}

	loadDocument(doc: CRDTDocument): void {
		loadEditorDocument(this._impl, doc);
	}

	onBeforeApply(
		hook: (ops: DocumentOp[], options: ApplyOptions) => DocumentOp[],
		options?: BeforeApplyHookOptions,
	): Unsubscribe {
		return this._pipeline.addBeforeApplyHook(
			hook,
			options?.priority ?? 500,
			options?.skipOrigins,
		);
	}

	facet<F extends Facet<unknown, unknown>>(facet: F): FacetOutput<F> {
		return this._facetRegistry.read(facet);
	}

	whenReady(): Promise<void> {
		return this._extensionLifecycle;
	}

	// ── Block Traversal ──────────────────────────────────────

	*blocks(type?: string): Iterable<BlockHandle> {
		yield* iterateBlocks(this._impl, type);
	}

	getBlock(blockId: string): BlockHandle | null {
		return getEditorBlock(this._impl, blockId);
	}

	firstBlock(): BlockHandle | null {
		return getFirstBlock(this._impl);
	}

	lastBlock(): BlockHandle | null {
		return getLastBlock(this._impl);
	}

	blockCount(): number {
		return getBlockCount(this._impl);
	}

	getBlockRevision(blockId: string): number {
		return getEditorBlockRevision(this._impl, blockId);
	}

	// ── Selection ────────────────────────────────────────────

	setSelection(
		selection: SelectionState,
		options?: { origin?: SelectionOrigin },
	): void {
		const before = this._selection.record.version;
		this._selection.set(selection, {
			origin: options?.origin ?? "programmatic",
		});
		const after = this._selection.record.version;
		if (after !== before) {
			this._facetRegistry.settle({
				selectionVersion: after,
			});
		}
	}

	getSelection(): SelectionState {
		return this._selection.getSelection();
	}

	selectBlock(blockId: string, options?: SelectionWriteOptions): void {
		this.setSelection(
			{ type: "block", blockIds: [blockId], head: blockId },
			options,
		);
	}

	selectBlocks(blockIds: string[], options?: SelectionWriteOptions): void {
		this.setSelection(
			{
				type: "block",
				blockIds,
				head: blockIds[blockIds.length - 1] ?? blockIds[0] ?? "",
			},
			options,
		);
	}

	selectCell(
		blockId: string,
		row: number,
		col: number,
		options?: SelectionWriteOptions,
	): void {
		this.setSelection(
			{
				type: "cell",
				blockId,
				anchor: { row, col },
				head: { row, col },
			},
			options,
		);
	}

	selectCellRange(
		blockId: string,
		anchor: { row: number; col: number },
		head: { row: number; col: number },
		options?: SelectionWriteOptions,
	): void {
		this.setSelection({ type: "cell", blockId, anchor, head }, options);
	}

	selectText(
		blockId: string,
		from: number,
		to: number,
		options?: SelectionWriteOptions,
	): void {
		this.selectTextRange(
			{ blockId, offset: from },
			{ blockId, offset: to },
			options,
		);
	}

	selectTextRange(
		anchor: { blockId: string; offset: number },
		focus: { blockId: string; offset: number },
		options?: SelectionWriteOptions,
	): void {
		this.setSelection(createTextSelection({ anchor, focus }), options);
	}

	selectAll(
		behavior?: SelectAllBehavior,
		options?: SelectionWriteOptions,
	): void {
		const snapshot = buildTransitionSnapshot(this);
		const next = escalateSelectAll(
			snapshot,
			toTransitionSelection(this),
			behavior,
		);
		this.setSelection(
			fromTransitionSelection(next, snapshot.blockOrder),
			options,
		);
	}

	getSelectedText(): string {
		return this._selection.getSelectedText();
	}

	getSelectedBlocks(): BlockHandle[] {
		return this._selection.getSelectedBlocks();
	}

	replaceSelection(content: string | Block[], options?: ApplyOptions): void {
		replaceEditorSelection(this, content, options);
	}

	deleteSelection(options?: ApplyOptions): void {
		deleteEditorSelection(this, options);
	}

	// ── Decorations ──────────────────────────────────────────

	requestDecorationUpdate(scope?: DecorationUpdateScope): void {
		const refresh = this._refreshDecorations(
			scope ? { kind: "scope", scope } : { kind: "functions" },
		);
		if (refresh.changedBlockIds.length === 0) return;
		this._emitter.emit(
			"decorationsChange",
			refresh.set.generation,
			refresh.changedBlockIds,
		);
	}

	getDecorations(): DecorationSet {
		return this._decorations;
	}

	// ── Events ───────────────────────────────────────────────

	on<K extends keyof PenEventMap>(
		event: K,
		handler: PenEventMap[K],
	): Unsubscribe;
	on(event: string, handler: (...args: unknown[]) => void): Unsubscribe;
	on(event: string, handler: (...args: unknown[]) => void): Unsubscribe {
		return this._emitter.on(event, handler);
	}

	private _refreshDecorations(
		trigger: DecorationTrigger = { kind: "full" },
	): DecorationRefresh {
		// Only blocks a source touched are re-merged; the rest keep their list
		// identity, so only touched blocks re-render (SCALE2).
		const refresh = this._decorationCollector.refresh(trigger);
		this._decorations = refresh.set;
		return refresh;
	}

	onSelectionChange(callback: PenEventMap["selectionChange"]): Unsubscribe {
		return this.on("selectionChange", callback);
	}

	onHistoryApplied(callback: PenEventMap["historyApplied"]): Unsubscribe {
		return this.on("historyApplied", callback);
	}

	// ── Extension State ──────────────────────────────────────

	getExtensionState<T>(name: string): T | undefined {
		return this._extensions.getExtensionState<T>(name);
	}

	// ── Normalization ────────────────────────────────────────

	normalizeAll(): void {
		this._engine.normalizeAll();
	}

	// ── Destroy ──────────────────────────────────────────────

	destroy(): Promise<void> {
		return destroyEditor(this._impl);
	}

	// ── Private ──────────────────────────────────────────────

	private _createPenDocument(crdtDoc: CRDTDocument): PenDocument {
		return createPenDocumentForEditor(this._impl, crdtDoc);
	}

	private _installProfilePolicyHook(): void {
		installProfilePolicyHook(this._impl);
	}

	private _enforceDocumentProfileBoundary(ops: DocumentOp[]): DocumentOp[] {
		return enforceDocumentProfileBoundary(this._impl, ops);
	}

	private _refreshCoreSlots(): void {
		refreshCoreSlots(this._impl);
	}

	private async _rebindActiveScope(): Promise<void> {
		await rebindActiveScope(this._impl);
	}

	private _refreshUndoManager(): void {
		refreshUndoManager(this._impl);
	}

	private async _activateExtensions(): Promise<void> {
		await activateEditorExtensions(this._impl);
	}

	private _queueExtensionLifecycle(task: () => Promise<void>): Promise<void> {
		return queueExtensionLifecycle(this._impl, task);
	}

	private _ensureInitialParagraph(): void {
		ensureInitialParagraph(this._impl);
	}

	private _createCommitEvent(event: CRDTEvent): DocumentCommitEvent {
		return createCommitEvent(this._impl, event);
	}

	private _dispatchCRDTEvent(event: CRDTEvent): void {
		dispatchCRDTEvent(this._impl, event);
	}

	private _recordPipelinePhase(phase: PipelinePhase): void {
		for (const listener of this._pipelinePhaseListeners) {
			listener(phase);
		}
	}

	private _onPipelinePhase(
		listener: (phase: PipelinePhase) => void,
	): Unsubscribe {
		this._pipelinePhaseListeners.push(listener);
		return () => {
			const index = this._pipelinePhaseListeners.indexOf(listener);
			if (index >= 0) {
				this._pipelinePhaseListeners.splice(index, 1);
			}
		};
	}

	private _captureSelectionBeforeForCommit(): void {
		this._selectionBeforeRecord = snapshotSelectionRecord(
			this._selection.record,
		);
	}

	private _syncDocumentProfileFromStorage(): void {
		syncDocumentProfileFromStorage(this._impl);
	}

	private _wireObservation(): void {
		wireEditorObservation(this._impl);
	}

	private _teardownObservation(): void {
		teardownEditorObservation(this._impl);
	}

	private _resolveBeforeApplyHooks(): ReadonlyArray<
		(ops: DocumentOp[], options: { origin?: OpOrigin }) => DocumentOp[]
	> {
		const registered = this._pipeline
			.getBeforeApplyHooks()
			.map((entry) => entry.hook);
		const registeredSet = new Set(registered);
		const extras = this._facetRegistry
			.read(beforeApplyFacet)
			.filter((hook) => !registeredSet.has(hook));
		return [...extras, ...registered];
	}
}

export function createEditor(options: CreateEditorOptions = {}): Editor {
	const session =
		options.documentSession ??
		createDocumentSession({
			adapter: options.crdt ?? yjsAdapter(),
			document: options.document,
			destroyWhenIdle: true,
			ownsDocuments: options.document == null,
		});
	try {
		return new EditorImpl(options, session);
	} catch (error) {
		if (!options.documentSession) session.destroy();
		throw error;
	}
}

export interface CreateHeadlessEditorOptions extends CreateEditorOptions {
	/**
	 * @deprecated This flag has no effect. Pass an explicit `preset` or
	 * `extensions`, or import `createHeadlessEditor` from `@input/pen`.
	 */
	useDefaultExtensions?: boolean;
}

export function createHeadlessEditor(
	options: CreateHeadlessEditorOptions = {},
): Editor {
	return createEditor(options);
}
