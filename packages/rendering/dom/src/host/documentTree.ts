import {
	isContainerBlockType,
	resolveBlockDirection,
	shouldRenderContainerChildren,
	usesInlineTextSelection,
	type ListItemSemantics,
	type ListSegment,
} from "@input/pen-core";
import type { BlockHandle, Editor, Unsubscribe } from "@input/pen-types";
import { createListSemanticsStore } from "../a11y/listSemantics";
import type { BlockSnapshot } from "../field-editor/blockNotifierTypes";
import type { FieldEditorImpl } from "../field-editor/fieldEditorImpl";
import { fullReconcileDeltasToDOM } from "../field-editor/reconciler";
import { measureWithRoot } from "../geometry/rootGeometry";
import { urlPolicyFromEditor } from "../security/resolveEditorUrl";
import { EDITOR_CHROME_CUSTOM_PROPERTIES } from "../styles/editorChrome";
import {
	buildDataAttributes,
	DATA_ATTRS,
	LIST_GROUP_ATTRIBUTES,
	listItemHostAttributes,
} from "../utils/dataAttributes";
import { resolveBlockTextAlignment } from "../utils/blockTextAlignment";
import { isDomHTMLElement } from "../utils/domNodes";
import { fieldEditorTextEntryAttrs } from "../utils/fieldEditorTextEntryAttrs";

export interface DocumentTree {
	readonly content: HTMLElement;
	readonly blocksHost: HTMLElement;
	/** Full walk: mount, and a fallback. Commits update only the blocks the notifier names. */
	sync(): void;
	/** Drops the tree's notifier subscriptions. */
	destroy(): void;
}

/** One rendered sibling list: its host element, its list group wrappers, and what it last rendered. */
interface SiblingHost {
	readonly element: HTMLElement;
	/** AX1 group wrappers by segment key. */
	readonly groups: Map<string, HTMLElement>;
	/**
	 * The root list's chunk wrappers (`DATA_ATTRS.blockChunk`), in document
	 * order; null for a container's children, which stay flat.
	 */
	readonly chunks: Set<HTMLElement> | null;
	segments: readonly ListSegment[];
}

/**
 * SCALE6: the root list is split into chunks of at most this many top-level
 * elements. A keystroke dirties one chunk, so the browser re-lays out that
 * chunk's elements and the list of chunks instead of every top-level block;
 * a chunk that outgrows the limit splits in half, and one that shrinks
 * below `MIN_CHUNK_SIZE` merges into the chunk before it.
 */
const MAX_CHUNK_SIZE = 128;
const MIN_CHUNK_SIZE = 16;

interface BlockNodes {
	element: HTMLElement;
	/**
	 * The block's type host, carrying `data-block-type`: `element` itself for a
	 * text block without a children host (one element per block), else
	 * `element`'s first child, the inline content host for a container with an
	 * inline title and a plain `div` for a block without inline content.
	 */
	body: HTMLElement;
	inline: HTMLElement | null;
	children: SiblingHost | null;
	/** The `text-align` last written on `element`, so updates never read CSSOM. */
	textAlign: string;
	/** The block revision the inline content was last reconciled at; -1 forces one. */
	reconciledRevision: number;
	/**
	 * A container's list-segment subscription; null for a leaf, whose only
	 * subscription is the shared `updateBlock` on its notifier entry, dropped
	 * by id (`unsubscribeBlock`), so a leaf holds no closure of its own. With a
	 * notifier that lacks `unsubscribeBlock`, it also drops the block's
	 * `subscribeBlock` handle.
	 */
	unsubscribeSegments: Unsubscribe | null;
}

const NO_SEGMENTS: readonly ListSegment[] = Object.freeze([]);

/**
 * The vanilla `mountEditor` document tree (SCALE6). Each block node listens
 * to its own block in the field editor's notifier and updates only itself;
 * a parent re-syncs its own child list when its list segments change, and
 * the root list re-syncs when the root segments change. Each run of list
 * items renders inside a `div[data-pen-list-group][role="list"]` (AX1).
 * Attributes and styles are written only when they differ, inline content is
 * reconciled only when the block's revision moved, and a reorder moves only
 * the nodes out of place, never recreating them.
 */
export function createDocumentTree(
	editor: Editor,
	fieldEditor: FieldEditorImpl,
	parent: HTMLElement,
	chrome = true,
): DocumentTree {
	const ownerDocument = parent.ownerDocument;
	const content = ownerDocument.createElement("div");
	content.setAttribute(DATA_ATTRS.editorContent, "");
	const blocksHost = ownerDocument.createElement("div");
	blocksHost.setAttribute(DATA_ATTRS.editorBlocksHost, "");
	setBooleanAttr(blocksHost, DATA_ATTRS.deferChunkLayout, chrome);
	content.append(blocksHost);
	// The first sync builds every block into the detached tree, which then
	// enters the document in one insertion instead of one per node; it is
	// attached before any block is acked, so an ack still sees a connected
	// element (P4).
	let attached = false;
	const attach = (): void => {
		if (attached) return;
		attached = true;
		parent.append(content);
	};

	const notifier = fieldEditor.blockNotifier;
	const listSemantics = createListSemanticsStore(notifier);
	const nodesByBlockId = new Map<string, BlockNodes>();
	const root: SiblingHost = {
		element: blocksHost,
		groups: new Map(),
		chunks: new Set(),
		segments: NO_SEGMENTS,
	};
	let syncDepth = 0;
	const pendingAcks: string[] = [];
	/** The element that held focus in the tree when the outermost list sync began. */
	let focusBeforeSync: HTMLElement | null = null;
	const rebuiltBlockIds: string[] = [];

	const destroyNodes = (blockId: string): void => {
		const nodes = nodesByBlockId.get(blockId);
		if (!nodes) return;
		nodesByBlockId.delete(blockId);
		unsubscribeNodes(blockId, nodes);
		nodes.element.remove();
		for (const childId of segmentBlockIds(nodes.children?.segments ?? NO_SEGMENTS)) {
			destroyNodes(childId);
		}
	};

	const syncList = (host: SiblingHost, segments: readonly ListSegment[]): void => {
		const previous = host.segments;
		host.segments = segments;
		const blockIds = segmentBlockIds(segments);
		const next = new Set(blockIds);
		for (const blockId of segmentBlockIds(previous)) {
			if (!next.has(blockId)) destroyNodes(blockId);
		}
		// A replacement document can exchange every block in a single sync.
		const sampleChunks = chrome && host === root &&
			(nodesByBlockId.size === 0 || blocksHost.childElementCount < 3);
		if (syncDepth === 0) focusBeforeSync = focusedElementIn(content);
		syncDepth += 1;
		const listItemIds = listItemBlockIds(segments);
		for (const blockId of blockIds) {
			const nodes = nodesByBlockId.get(blockId);
			const isListItem = listItemIds.has(blockId);
			if (nodes && !(isListItem && nodes.inline === nodes.element)) continue;
			// AX1: a one-element text block that became a list item is rebuilt
			// with a separate inline host, so its editable surface never takes
			// the list-item role; the new element is acked like any new one (P4).
			if (nodes) {
				destroyNodes(blockId);
				rebuiltBlockIds.push(blockId);
			}
			mountNodes(blockId, isListItem);
			pendingAcks.push(blockId);
		}
		reorderSegments(host, segments, nodesByBlockId, ownerDocument);
		syncDepth -= 1;
		if (syncDepth !== 0) return;
		attach();
		if (sampleChunks && blocksHost.childElementCount >= 3) {
			estimateChunkHeights(parent, blocksHost);
		}
		flushAcks();
	};

	// P4 (W3.R8): a new element is acked in this turn, once the outermost
	// list sync has put it (and any parent mounted with it) in the document.
	// A move into another list group wrapper blurs the moved element, so a
	// move that dropped focus held in the tree is acked too.
	const flushAcks = (): void => {
		const blockIds = pendingAcks.splice(0);
		for (const blockId of blockIds) {
			const element = nodesByBlockId.get(blockId)?.element;
			if (element?.isConnected)
				fieldEditor.ackBlockMounted(blockId, element);
		}
		const focused = focusBeforeSync;
		focusBeforeSync = null;
		if (focused?.isConnected && ownerDocument.activeElement !== focused) {
			fieldEditor.ackBlockMoved(focused);
		}
		// AX1: a block rebuilt in another form replaced the focused field's
		// host; the field attaches to the new host in this turn, which takes
		// focus back as an attach after a remount does.
		const rebuilt = rebuiltBlockIds.splice(0);
		const focusBlockId = fieldEditor.focusBlockId;
		if (
			focused &&
			!focused.isConnected &&
			focusBlockId !== null &&
			rebuilt.includes(focusBlockId)
		) {
			const inline = nodesByBlockId.get(focusBlockId)?.inline;
			if (inline) fieldEditor.attachElement(inline);
		}
	};

	const updateBlock = (blockId: string): void => {
		const nodes = nodesByBlockId.get(blockId);
		const block = editor.getBlock(blockId);
		if (!nodes || !block) return;
		const snapshot = notifier.getBlockSnapshot(blockId);
		updateBlockNodes(editor, nodes, block, snapshot);
		writeListItemAttributes(nodes.element, listSemantics.getItem(blockId));
		if (nodes.children) {
			const segments =
				snapshot.childIds.length > 0 && shouldRenderContainerChildren(editor, block)
					? listSemantics.getSegments(blockId)
					: NO_SEGMENTS;
			if (segments !== nodes.children.segments) syncList(nodes.children, segments);
		}
	};

	const unsubscribeNodes = (blockId: string, nodes: BlockNodes): void => {
		notifier.unsubscribeBlock?.(blockId, updateBlock);
		nodes.unsubscribeSegments?.();
	};

	const templates = createNodeTemplates(ownerDocument);
	const mountNodes = (blockId: string, isListItem: boolean): void => {
		const nodes = createBlockNodes(editor, blockId, templates, isListItem);
		nodesByBlockId.set(blockId, nodes);
		if (notifier.unsubscribeBlock) {
			// One function for every block: the built-in notifier calls it with
			// the block's id, so leaves hold no closure.
			notifier.subscribeBlock(blockId, updateBlock);
		} else {
			// A host's own notifier may predate the id argument and call
			// `onChange()` bare, so it gets a closure, unsubscribed through the
			// handle kept in the slot a leaf leaves empty.
			nodes.unsubscribeSegments = notifier.subscribeBlock(blockId, () =>
				updateBlock(blockId),
			);
		}
		// A container also hears its own sibling list's segments: a child's list
		// type can change without its child ids changing.
		if (nodes.children) {
			const unsubscribeSegments = notifier.subscribeListSegments(blockId, () =>
				updateBlock(blockId),
			);
			const unsubscribeOwn = nodes.unsubscribeSegments;
			nodes.unsubscribeSegments = unsubscribeOwn
				? () => {
						unsubscribeOwn();
						unsubscribeSegments();
					}
				: unsubscribeSegments;
		}
		updateBlock(blockId);
	};

	const syncRoots = (): void => {
		const segments = listSemantics.getSegments(null);
		if (segments !== root.segments) syncList(root, segments);
	};

	const sync = (): void => {
		root.segments = NO_SEGMENTS;
		for (const blockId of [...nodesByBlockId.keys()]) destroyNodes(blockId);
		syncRoots();
	};

	// Root ids change only on structural commits, which also refresh the root
	// segments, so the segment channel alone keeps the root list current.
	const unsubscribeRoot = notifier.subscribeListSegments(null, syncRoots);
	syncRoots();
	attach();

	// While expanded, the blocks host is this editor's field surface, as the
	// React and Vue hosts mark it; unmarked, HOST9 would read focus on it as a
	// foreign text control's.
	const syncBlocksHostSurface = (): void => {
		writeBlocksHostSurface(
			editor,
			blocksHost,
			notifier.getSurfaceSnapshot().mode === "expanded",
		);
	};
	const unsubscribeSurface = notifier.subscribeSurface(syncBlocksHostSurface);
	syncBlocksHostSurface();

	return {
		content,
		blocksHost,
		sync,
		destroy() {
			unsubscribeSurface();
			unsubscribeRoot();
			for (const [blockId, nodes] of nodesByBlockId) unsubscribeNodes(blockId, nodes);
			nodesByBlockId.clear();
			listSemantics.dispose();
		},
	};
}

/**
 * SCALE7: sample the two ends before a same-turn caret move can plan a
 * scroll. Only the ends need layout. Count blocks inside each skipped chunk
 * because a single list group can hold thousands of them.
 */
function estimateChunkHeights(root: HTMLElement, host: HTMLElement): void {
	const view = host.ownerDocument.defaultView;
	if (!view || !host.isConnected) return;
	const chunks = Array.from(host.children).filter(isDomHTMLElement);
	const first = chunks.shift();
	const last = chunks.pop();
	const sample = chunks.find((chunk) => !chunk.matches(":focus-within"));
	if (!first || !last || !sample) return;
	const blockCount = (chunk: HTMLElement): number =>
		chunk.querySelectorAll(`[${DATA_ATTRS.editorBlock}]`).length;
	const blockHeight = measureWithRoot(root, () => {
		// Check support, print and host overrides before requesting layout.
		if (view.getComputedStyle(sample).contentVisibility !== "auto") return 0;
		let height = first.offsetHeight + last.offsetHeight;
		let count = blockCount(first) + blockCount(last);
		// Trim the tallest and shortest text blocks. One oversized paragraph
		// at the start otherwise inflates the estimate for every chunk.
		const heights = [...first.children, ...last.children]
			.filter(isDomHTMLElement)
			.filter((child) => child.hasAttribute(DATA_ATTRS.inlineContent))
			.map((child) => child.offsetHeight);
		if (heights.length > 2) {
			height -= Math.max(...heights) + Math.min(...heights);
			count -= 2;
		}
		return count ? height / count : 0;
	});
	if (blockHeight <= 0) return;
	for (const chunk of chunks) {
		const height = Math.round(blockCount(chunk) * blockHeight);
		chunk.style.setProperty(EDITOR_CHROME_CUSTOM_PROPERTIES.chunkHeight, `${height}px`);
	}
}

/**
 * Per-tree prototypes the block nodes are cloned from. A clone shares its
 * prototype's attribute storage and parsed inline style in Blink until one of
 * its own attributes is written, so ten thousand text blocks of one type hold
 * one copy of the RI1/RI5 declarations instead of one each; a block's own
 * attributes (`data-block-id`, a changed type) copy only that element's
 * attribute list, and the parsed style stays shared. Bounded by the tree's
 * lifetime and the schema's block types (SCALE4).
 */
interface NodeTemplates {
	readonly ownerDocument: Document;
	block: HTMLElement | null;
	readonly inlineByType: Map<string, HTMLElement>;
	readonly textBlockByType: Map<string, HTMLElement>;
}

function createNodeTemplates(ownerDocument: Document): NodeTemplates {
	return { ownerDocument, block: null, inlineByType: new Map(), textBlockByType: new Map() };
}

function blockTemplate(templates: NodeTemplates): HTMLElement {
	if (templates.block) return templates.block;
	const element = templates.ownerDocument.createElement("div");
	element.setAttribute(DATA_ATTRS.editorBlock, "");
	// Written empty here so the id keeps its place among the attributes when
	// the clone sets it.
	element.setAttribute(DATA_ATTRS.blockId, "");
	element.tabIndex = -1;
	// RI1: unicode-bidi does not inherit; each block isolates its own run.
	// Written as the attribute, not through `element.style`: a CSSOM read or
	// write keeps a style declaration wrapper alive per element.
	element.setAttribute("style", BLOCK_HOST_STYLE);
	templates.block = element;
	return element;
}

function inlineTemplate(templates: NodeTemplates, blockType: string): HTMLElement {
	const existing = templates.inlineByType.get(blockType);
	if (existing) return existing;
	const inline = templates.ownerDocument.createElement("span");
	inline.setAttribute(DATA_ATTRS.inlineContent, "");
	inline.setAttribute(DATA_ATTRS.fieldEditorSurface, "");
	// RI1, and RI5: stored newlines and repeated spaces are document
	// characters; under the initial `normal` they collapse and become
	// unreachable.
	inline.setAttribute("style", INLINE_CONTENT_STYLE);
	// The type the first update writes, so that write is a no-op.
	inline.setAttribute(DATA_ATTRS.blockType, blockType);
	templates.inlineByType.set(blockType, inline);
	return inline;
}

/**
 * A text block without a children host is one element: the block host is its
 * inline content host and type host (SCALE6). It carries the block host's
 * attributes and the inline content host's, and the RI5 style, which includes
 * the block's RI1 isolation. One element instead of two drops a block box,
 * its style, its fragments and its attribute data per text block.
 */
function textBlockTemplate(templates: NodeTemplates, blockType: string): HTMLElement {
	const existing = templates.textBlockByType.get(blockType);
	if (existing) return existing;
	const element = templates.ownerDocument.createElement("div");
	element.setAttribute(DATA_ATTRS.editorBlock, "");
	element.setAttribute(DATA_ATTRS.blockId, "");
	element.tabIndex = -1;
	element.setAttribute(DATA_ATTRS.inlineContent, "");
	element.setAttribute(DATA_ATTRS.fieldEditorSurface, "");
	element.setAttribute("style", INLINE_CONTENT_STYLE);
	element.setAttribute(DATA_ATTRS.blockType, blockType);
	templates.textBlockByType.set(blockType, element);
	return element;
}

function cloneTemplate(template: HTMLElement): HTMLElement {
	return template.cloneNode(false) as HTMLElement;
}

function createBlockNodes(
	editor: Editor,
	blockId: string,
	templates: NodeTemplates,
	isListItem: boolean,
): BlockNodes {
	const ownerDocument = templates.ownerDocument;
	const block = editor.getBlock(blockId);
	// Read once: each `type` read is a read of the block's stored map (SCALE2).
	const blockType = block?.type;
	const schema = blockType ? editor.schema.resolve(blockType) : null;
	const isText = Boolean(blockType && usesInlineTextSelection(schema));
	const isContainer = Boolean(blockType && isContainerBlockType(editor, blockType));
	// AX1: a list item's block host carries the list-item role, so its inline
	// surface stays a separate element: the editable host never takes that role.
	if (blockType && isText && !isContainer && !isListItem) {
		const element = cloneTemplate(textBlockTemplate(templates, blockType));
		element.setAttribute(DATA_ATTRS.blockId, blockId);
		return {
			element,
			body: element,
			inline: element,
			children: null,
			textAlign: "",
			reconciledRevision: -1,
			unsubscribeSegments: null,
		};
	}
	const element = cloneTemplate(blockTemplate(templates));
	element.setAttribute(DATA_ATTRS.blockId, blockId);

	const inline =
		blockType && isText
			? cloneTemplate(inlineTemplate(templates, blockType))
			: null;
	// A container's inline title host is its type host; a block without
	// inline content gets a separate one.
	const body = inline ?? ownerDocument.createElement("div");
	element.append(body);

	const childrenHost = isContainer ? ownerDocument.createElement("div") : null;
	if (childrenHost) {
		element.append(childrenHost);
	}

	return {
		element,
		body,
		inline,
		children: childrenHost
			? {
					element: childrenHost,
					groups: new Map(),
					chunks: null,
					segments: NO_SEGMENTS,
				}
			: null,
		textAlign: "",
		reconciledRevision: -1,
		unsubscribeSegments: null,
	};
}

const BLOCK_HOST_STYLE = "unicode-bidi: isolate;";
const INLINE_CONTENT_STYLE = "unicode-bidi: isolate; white-space: pre-wrap;";

/** AX1: the list-item role and position on the block host; removed when the block leaves a list. */
function writeListItemAttributes(
	element: HTMLElement,
	item: ListItemSemantics | null,
): void {
	const attributes = listItemHostAttributes(item);
	for (const name of LIST_ITEM_ATTRIBUTE_NAMES) {
		setAttr(element, name, attributes?.[name] ?? null);
	}
}

const LIST_ITEM_ATTRIBUTE_NAMES = [
	"role",
	"aria-level",
	"aria-posinset",
	"aria-setsize",
] as const;

function updateBlockNodes(
	editor: Editor,
	nodes: BlockNodes,
	block: BlockHandle,
	snapshot: BlockSnapshot,
): void {
	// Read once: each `type` read is a read of the block's stored map (SCALE2).
	const blockType = block.type;
	setAttr(nodes.element, DATA_ATTRS.blockType, blockType);
	setAttr(nodes.body, DATA_ATTRS.blockType, blockType);
	// `props` builds a fresh record from the block map on every read.
	const props = block.props;
	setAttr(
		nodes.element,
		"dir",
		resolvedContentDir(editor, block, props) ?? null,
	);
	const textAlign = resolveBlockTextAlignment({ props }) ?? "";
	if (textAlign !== nodes.textAlign) {
		nodes.textAlign = textAlign;
		nodes.element.style.textAlign = textAlign;
	}

	const { field } = snapshot;
	setBooleanAttr(nodes.element, DATA_ATTRS.focused, field.isFieldFocus);
	if (!nodes.inline) return;
	setBooleanAttr(
		nodes.inline,
		DATA_ATTRS.fieldEditorActiveSurface,
		field.isEditing && field.expandedRole === null,
	);
	reconcileInline(editor, nodes, block, snapshot);
}

/**
 * Reconciles inline content when the revision moved since the last reconcile,
 * or when the field editor just released a block it owned (its DOM may hold
 * the backend's edits). An owned block is the field editor's to write.
 */
function reconcileInline(
	editor: Editor,
	nodes: BlockNodes,
	block: BlockHandle,
	snapshot: BlockSnapshot,
): void {
	const inline = nodes.inline;
	if (!inline) return;
	if (isFieldEditorOwned(snapshot)) {
		nodes.reconciledRevision = -1;
		return;
	}
	const revision = snapshot.commit.revision;
	if (revision === nodes.reconciledRevision) return;
	nodes.reconciledRevision = revision;
	// `inlineDeltas` keeps inline atoms; `textDeltas` maps them to "", which
	// rendered an inactive block's mentions and inline apps as nothing.
	// Each read returns fresh deltas, so a text delta is passed as it is.
	const deltas = block.inlineDeltas().map((delta) =>
		typeof delta.insert === "string"
			? (delta as typeof delta & { insert: string })
			: { ...delta, insert: { type: delta.insert.type, props: delta.insert.props } },
	);
	fullReconcileDeltasToDOM(deltas, inline, editor.schema, {
		urlPolicy: urlPolicyFromEditor(editor),
	});
}

function isFieldEditorOwned(snapshot: BlockSnapshot): boolean {
	return snapshot.field.expandedRole !== null || snapshot.field.isEditing;
}

/** The focused element when it is inside `container`, else null. */
function focusedElementIn(container: HTMLElement): HTMLElement | null {
	const active = container.ownerDocument.activeElement;
	return isDomHTMLElement(active) && container.contains(active) ? active : null;
}

/**
 * The blocks a sibling list groups as list items. Read from the segments the
 * sync is placing, which are current for this commit; the per-block list
 * semantics may still hold the previous commit's slice.
 */
function listItemBlockIds(segments: readonly ListSegment[]): Set<string> {
	const blockIds = new Set<string>();
	for (const segment of segments) {
		if (segment.kind === "list") for (const blockId of segment.blockIds) blockIds.add(blockId);
	}
	return blockIds;
}

function segmentBlockIds(segments: readonly ListSegment[]): string[] {
	const blockIds: string[] = [];
	for (const segment of segments) {
		if (segment.kind === "block") blockIds.push(segment.blockId);
		else blockIds.push(...segment.blockIds);
	}
	return blockIds;
}

/**
 * Puts a sibling list's segment elements (group wrappers and block elements)
 * in segment order, then each group's block elements in group order. A
 * wrapper is reused by its key; nodes move, they are never recreated, and
 * only nodes out of place are moved. Wrappers no segment names are removed.
 */
function reorderSegments(
	host: SiblingHost,
	segments: readonly ListSegment[],
	nodesByBlockId: Map<string, BlockNodes>,
	ownerDocument: Document,
): void {
	const liveGroups = new Set<string>();
	const elements: HTMLElement[] = [];
	for (const segment of segments) {
		if (segment.kind === "block") {
			const nodes = nodesByBlockId.get(segment.blockId);
			if (nodes) elements.push(nodes.element);
			continue;
		}
		liveGroups.add(segment.key);
		let group = host.groups.get(segment.key);
		if (!group) {
			group = ownerDocument.createElement("div");
			for (const [name, value] of Object.entries(LIST_GROUP_ATTRIBUTES)) {
				group.setAttribute(name, value);
			}
			host.groups.set(segment.key, group);
		}
		elements.push(group);
		placeInOrder(
			group,
			segment.blockIds.flatMap((blockId) => {
				const element = nodesByBlockId.get(blockId)?.element;
				return element ? [element] : [];
			}),
		);
	}
	if (host.chunks) placeInChunks(host.element, host.chunks, elements, ownerDocument);
	else placeInOrder(host.element, elements);
	for (const [key, group] of host.groups) {
		if (liveGroups.has(key)) continue;
		host.groups.delete(key);
		group.remove();
	}
}

interface ChunkRun {
	chunk: HTMLElement | null;
	elements: HTMLElement[];
}

/**
 * Puts `elements` in order into the host's chunk wrappers (SCALE6). Each
 * element stays in the chunk that holds it while document order allows, so
 * an edit moves no node outside its own chunk; a new element, or one moved
 * out of order, joins the chunk of the element before it (or after it, at
 * the start). A chunk keeps its place only in its old order: an element of a
 * later chunk does not start that chunk while an earlier one still has
 * elements to come. Only a chunk that splits or merges moves nodes, and they
 * move, never recreated.
 */
function placeInChunks(
	host: HTMLElement,
	chunks: Set<HTMLElement>,
	elements: readonly HTMLElement[],
	ownerDocument: Document,
): void {
	const chunkOf = (element: HTMLElement): HTMLElement | null => {
		const parent = element.parentElement;
		return parent && chunks.has(parent) ? parent : null;
	};
	const remaining = new Map<HTMLElement, number>();
	for (const element of elements) {
		const own = chunkOf(element);
		if (own) remaining.set(own, (remaining.get(own) ?? 0) + 1);
	}
	// Live chunks in their current document order.
	const order: HTMLElement[] = [];
	for (const child of Array.from(host.children)) {
		if (isDomHTMLElement(child) && remaining.has(child)) order.push(child);
	}
	let next = 0;
	const canStart = (own: HTMLElement): boolean => {
		const index = order.indexOf(own, next);
		if (index < 0) return false;
		for (let skipped = next; skipped < index; skipped += 1) {
			if ((remaining.get(order[skipped]) ?? 0) > 0) return false;
		}
		next = index + 1;
		return true;
	};

	const runs: ChunkRun[] = [];
	let leading: HTMLElement[] = [];
	let current = null as ChunkRun | null;
	for (const element of elements) {
		const own = chunkOf(element);
		if (own) remaining.set(own, remaining.get(own)! - 1);
		if (own && own !== current?.chunk && canStart(own)) {
			current = { chunk: own, elements: leading };
			leading = [];
			runs.push(current);
		}
		if (current) current.elements.push(element);
		else leading.push(element);
	}
	if (leading.length > 0) runs.push({ chunk: null, elements: leading });

	const sized: ChunkRun[] = [];
	for (const run of runs) {
		const previous = sized[sized.length - 1];
		if (
			previous &&
			run.elements.length < MIN_CHUNK_SIZE &&
			previous.elements.length + run.elements.length <= MAX_CHUNK_SIZE
		) {
			previous.elements.push(...run.elements);
			continue;
		}
		if (run.elements.length <= MAX_CHUNK_SIZE) {
			sized.push(run);
			continue;
		}
		const pieces = Math.ceil(run.elements.length / (MAX_CHUNK_SIZE / 2));
		const size = Math.ceil(run.elements.length / pieces);
		for (let start = 0; start < run.elements.length; start += size) {
			sized.push({
				chunk: start === 0 ? run.chunk : null,
				elements: run.elements.slice(start, start + size),
			});
		}
	}

	const placed: HTMLElement[] = [];
	for (const run of sized) {
		let chunk = run.chunk;
		if (!chunk) {
			chunk = ownerDocument.createElement("div");
			chunk.setAttribute(DATA_ATTRS.blockChunk, "");
			chunks.add(chunk);
		}
		placeInOrder(chunk, run.elements);
		placed.push(chunk);
	}
	placeInOrder(host, placed);
	const live = new Set(placed);
	for (const chunk of chunks) {
		if (live.has(chunk)) continue;
		chunks.delete(chunk);
		chunk.remove();
	}
}

/**
 * One forward walk over `parent`'s element children; only nodes out of place
 * are moved. The walk follows sibling links: indexing the live `children`
 * collection after an insert re-walks it from the start, which made a mount
 * of N blocks quadratic.
 */
function placeInOrder(parent: HTMLElement, elements: readonly HTMLElement[]): void {
	let cursor = parent.firstElementChild;
	for (const element of elements) {
		if (cursor === element) {
			cursor = cursor.nextElementSibling;
			continue;
		}
		parent.insertBefore(element, cursor);
	}
}

function writeBlocksHostSurface(
	editor: Editor,
	blocksHost: HTMLElement,
	expanded: boolean,
): void {
	setBooleanAttr(blocksHost, DATA_ATTRS.fieldEditorSurface, expanded);
	for (const [name, value] of Object.entries(
		fieldEditorTextEntryAttrs(expanded, editor),
	)) {
		setAttr(blocksHost, name, value == null ? null : String(value));
	}
}

/** Writes only when the value differs; null removes. */
function setAttr(
	element: HTMLElement,
	name: string,
	value: string | null,
): void {
	if (element.getAttribute(name) === value) return;
	if (value === null) element.removeAttribute(name);
	else element.setAttribute(name, value);
}

/**
 * `buildDataAttributes`'s encoding of `true` per attribute name; `false` is
 * absence. Bounded by the boolean attribute names this module writes (SCALE4).
 */
const presentBooleanAttrValues = new Map<string, string | null>();

function setBooleanAttr(
	element: HTMLElement,
	name: string,
	value: boolean,
): void {
	if (!value) {
		setAttr(element, name, null);
		return;
	}
	let encoded = presentBooleanAttrValues.get(name);
	if (encoded === undefined) {
		encoded = buildDataAttributes({ [name]: true })[name] ?? null;
		presentBooleanAttrValues.set(name, encoded);
	}
	setAttr(element, name, encoded);
}

function resolvedContentDir(
	editor: Editor,
	block: BlockHandle,
	props: BlockHandle["props"],
): "ltr" | "rtl" | undefined {
	// The props this update already read, so direction does not build them again.
	const resolved = resolveBlockDirection(editor, block, props);
	if (props.direction === "ltr" || props.direction === "rtl") {
		return resolved;
	}
	return resolved === "rtl" ? "rtl" : undefined;
}
