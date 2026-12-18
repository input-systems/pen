import type {
	ApplyOptions,
	Awareness,
	BlockHandle,
	ChangeSummary,
	CRDTAdapter,
	CRDTDocument,
	CRDTEvent,
	DecorationSet,
	DocumentOp,
	DocumentProfile,
	DocumentScope,
	DocumentSession,
	EditorViewMode,
	Facet,
	FacetOutput,
	OpOrigin,
	PenDocument,
	PipelinePhase,
	SchemaRegistry,
	SelectionRecord,
	UndoManager,
	Unsubscribe,
} from "@input/pen-types";
import type { BlockIndex, StoredBlockReader } from "../changes/blockIndex";
import type { SchemaEngineImpl } from "../schema/normalize";
import type { FacetRegistryImpl } from "../facets/registry";
import type { ApplyPipeline } from "./apply";
import type { DecorationCollector, DecorationRefresh, DecorationTrigger } from "./decorationCollector";
import type { DocumentStateImpl } from "./documentState";
import type { EventEmitter } from "./events";
import type { ExtensionManagerImpl } from "./extensionManager";
import type { EditorAnchorsImpl } from "./anchors";
import type { SelectionAuthorityImpl } from "./selection";
import type { CRDTUnknownMap } from "./crdtShapes";

/** Intermediate commit object used to stamp revisions before `CommitEvent` is built. */
export interface DocumentCommitEvent {
	commitId: number;
	ops: readonly DocumentOp[];
	origin: OpOrigin;
	affectedBlocks: string[];
	blockRevisions: Readonly<Record<string, number>>;
	scope?: DocumentScope;
}

/** Block traversal, mutation apply, and destroy helpers. */
export interface EditorApiContext {
	readonly _adapter: CRDTAdapter;
	_crdtDoc: CRDTDocument;
	_doc: PenDocument;
	_engine: SchemaEngineImpl;
	_awareness: Awareness | null;
	_documentSession: DocumentSession | null;
	_documentScope: DocumentScope;
	readonly _viewId: string;
	readonly _emitter: EventEmitter;
	readonly _pipeline: ApplyPipeline;
	readonly _slots: Map<string, unknown>;
	readonly _facetRegistry: FacetRegistryImpl;
	readonly _blockRevisions: Map<string, number>;
	_isDestroyed: boolean;
	_extensionLifecycle: Promise<void>;
	readonly _extensions: ExtensionManagerImpl;
	_decorations: DecorationSet;
	readonly _decorationCollector: DecorationCollector;
	_pendingSummary: ChangeSummary | null;
	_deferredCRDTEvent: CRDTEvent | null;
	_lastChangeSummary: ChangeSummary | null;
	_blockIndex: BlockIndex;
	/** The last commit's block-map reads, valid until the next transaction (SCALE2). */
	_storedBlocks: StoredBlockReader | null;
	readonly _documentState: DocumentStateImpl;
	_releaseSession: Unsubscribe | null;
	readonly _registry: SchemaRegistry;
	undoManager: UndoManager;
	_getRawBlockMap(blockId: string): CRDTUnknownMap | null;
	_onPipelinePhase(listener: (phase: PipelinePhase) => void): Unsubscribe;
	_recordMutationGroupMetadata(
		origin: OpOrigin,
		groupId: string | undefined,
	): void;
	_refreshUndoManager(): void;
	_queueExtensionLifecycle(task: () => Promise<void>): Promise<void>;
	_teardownObservation(): void;
	_rebindActiveScope(): Promise<void>;
	apply(ops: DocumentOp[], options?: ApplyOptions): void;
	getBlock(blockId: string): BlockHandle | null;
	facet<F extends Facet<unknown, unknown>>(facet: F): FacetOutput<F>;
}

/** Document binding, scope lifecycle, commit dispatch, observation. */
export interface EditorLifecycleContext extends EditorApiContext {
	_anchors: EditorAnchorsImpl;
	_selection: SelectionAuthorityImpl;
	_documentProfile: DocumentProfile;
	readonly _explicitEditorViewMode: EditorViewMode | null;
	_editorViewMode: EditorViewMode;
	_clientId: number;
	_commitId: number;
	_selectionBeforeRecord: SelectionRecord | null;
	_unsubSummary: Unsubscribe | null;
	_unsubObserve: Unsubscribe | null;
	_createPenDocument(crdtDoc: CRDTDocument): PenDocument;
	_enforceDocumentProfileBoundary(ops: DocumentOp[]): DocumentOp[];
	_resolveBeforeApplyHooks(): ReadonlyArray<
		(ops: DocumentOp[], options: { origin?: OpOrigin }) => DocumentOp[]
	>;
	_dispatchCRDTEvent(event: CRDTEvent): void;
	_createCommitEvent(event: CRDTEvent): DocumentCommitEvent;
	_recordPipelinePhase(phase: PipelinePhase): void;
	_captureSelectionBeforeForCommit(): void;
	_refreshDecorations(trigger?: DecorationTrigger): DecorationRefresh;
	_activateExtensions(): Promise<void>;
	_syncDocumentProfileFromStorage(): void;
	_wireObservation(): void;
	_refreshCoreSlots(): void;
}

export type EditorImplInternal = EditorLifecycleContext;
