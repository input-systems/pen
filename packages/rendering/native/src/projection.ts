import {
	getListItemSemantics,
	multiplayerControllerFacet,
	usesInlineTextSelection,
} from "@input/pen-core";
import type { Editor, InlineNodeDeltaInsert, Point } from "@input/pen-types";

/** A range of UTF-16 offsets in the projected text. */
export interface NativeRange {
	start: number;
	end: number;
}

/** A styled span of the projected text. An empty block projects one empty run. */
export interface TextRun extends NativeRange {
	block: string;
	level?: number;
	indent?: number;
	index?: number;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strikethrough: boolean;
	link?: string;
	textAlignment?: string;
	textColor?: string;
	backgroundColor?: string;
	code?: boolean;
	atom?: { text: string; label: string };
}

interface ProjectedBlock extends NativeRange {
	id: string;
	hiddenBefore: number;
	parentId: string | null;
	hasChildren: boolean;
}

// structural like pen-dom's remote carets: the renderer layer sits below the multiplayer extension
interface PeerSource {
	getPeers(): readonly {
		user: { color?: string };
		cursor: Point | null;
		selection: { kind: string; anchor?: Point; head?: Point } | null;
	}[];
	subscribe(listener: () => void): () => void;
}

// the view draws whole levels, and a fractional value would fail to decode on iOS
function toLevel(value: unknown, min: number, max: number) {
	return typeof value === "number" && Number.isFinite(value)
		? Math.min(max, Math.max(min, Math.floor(value)))
		: undefined;
}

function markColor(mark: unknown) {
	if (!mark || typeof mark !== "object" || !("color" in mark)) return;
	return typeof mark.color === "string" ? mark.color : undefined;
}

export function inlineLabel(editor: Editor, insert: InlineNodeDeltaInsert) {
	const schema = editor.schema.resolveInline(insert.type);
	const { props } = insert;
	const describe = schema?.a11y?.label;
	const label =
		(typeof describe === "function" ? describe(props) : describe) ||
		insert.type;
	const text =
		schema?.serialize.toText?.(props) ||
		schema?.serialize.toMarkdown?.("", props) ||
		label;
	return { text, label };
}

/** The editable blocks as one string, with a newline between blocks and one unit per inline atom. */
export function getProjection(editor: Editor) {
	const blocks = new Map<string, ProjectedBlock>();
	const runs: TextRun[] = [];
	const images: Array<{
		id: string;
		revision: number;
		start: number;
		src: string;
		alt: string;
		width?: number;
	}> = [];
	const links: Array<NativeRange & { href: string }> = [];
	const lists = getListItemSemantics(
		editor,
		editor.documentState.rootBlockIds(),
	);
	let text = "";
	for (const block of editor.documentState.allBlocks()) {
		if (
			block.type !== "image" &&
			!usesInlineTextSelection(editor.schema.resolve(block.type))
		)
			continue;
		if (blocks.size) text += "\n";
		const start = text.length;
		const list = lists.get(block.id);
		const style = {
			block: block.type,
			textAlignment:
				typeof block.props.textAlignment === "string"
					? block.props.textAlignment
					: undefined,
			level:
				block.type === "heading"
					? toLevel(block.props.level, 1, 6)
					: undefined,
			indent: toLevel(list ? list.level - 1 : block.props.indent, 0, 10),
			index: list?.posinset,
			bold: false,
			italic: false,
			underline: false,
			strikethrough: false,
		};
		if (block.type === "image") {
			const { src, alt, width } = block.props;
			images.push({
				id: block.id,
				revision: editor.getBlockRevision(block.id),
				start,
				src: typeof src === "string" ? src : "",
				alt: typeof alt === "string" ? alt : "",
				width:
					typeof width === "number" && width > 0 ? width : undefined,
			});
			text += "\uFFFC";
			runs.push({ ...style, start, end: text.length });
		} else
			for (const { insert, attributes } of block.inlineDeltas()) {
				const from = text.length;
				text += typeof insert === "string" ? insert : "\uFFFC";
				const href = (attributes?.link as { href?: unknown } | null)
					?.href;
				const link = typeof href === "string" ? href : undefined;
				// a link spans several runs when the text inside it changes style
				const previous = links[links.length - 1];
				if (link && previous?.href === link && previous.end === from)
					previous.end = text.length;
				else if (link)
					links.push({ start: from, end: text.length, href: link });
				const atom =
					typeof insert === "string"
						? undefined
						: inlineLabel(editor, insert);
				runs.push({
					atom,
					...style,
					start: from,
					end: text.length,
					bold: Boolean(attributes?.bold),
					italic: Boolean(attributes?.italic),
					underline: Boolean(attributes?.underline),
					strikethrough: Boolean(attributes?.strikethrough),
					link,
					textColor: markColor(attributes?.textColor),
					backgroundColor:
						markColor(attributes?.backgroundColor) ??
						markColor(attributes?.highlight),
					code: attributes?.code ? true : undefined,
				});
			}
		if (text.length === start) runs.push({ ...style, start, end: start });
		blocks.set(block.id, {
			id: block.id,
			start,
			end: text.length,
			hiddenBefore:
				editor.documentState.preorderIndexOf(block.id) - blocks.size,
			parentId: editor.documentState.parentOf(block.id),
			hasChildren: editor.documentState.childrenOf(block.id).length > 0,
		});
	}
	return { text, runs, blocks, links, images };
}

export type Projection = ReturnType<typeof getProjection>;

export const splitsSurrogatePair = (text: string, offset: number) =>
	(text.codePointAt(offset - 1) ?? 0) > 0xffff;

/** The Pen points of a native range, or null when the range is invalid or crosses content the view does not show. */
export function toPenRange(projection: Projection, range: NativeRange) {
	const { start, end } = range;
	if (
		!Number.isInteger(start) ||
		!Number.isInteger(end) ||
		start < 0 ||
		end < start ||
		splitsSurrogatePair(projection.text, start) ||
		splitsSurrogatePair(projection.text, end)
	)
		return null;
	let first: ProjectedBlock | undefined;
	let last: ProjectedBlock | undefined;
	for (const block of projection.blocks.values()) {
		if (start <= block.end) first ??= block;
		if (end <= block.end) {
			last = block;
			break;
		}
	}
	if (!first || !last) return null;
	// merging across a hidden block or into a parent could delete content the view never displayed
	if (
		last.hiddenBefore !== first.hiddenBefore ||
		first.parentId !== last.parentId ||
		(first !== last && last.hasChildren)
	)
		return null;
	return {
		anchor: { blockId: first.id, offset: start - first.start },
		focus: { blockId: last.id, offset: end - last.start },
	};
}

function toNativeRange(projection: Projection, anchor: Point, focus: Point) {
	const first = projection.blocks.get(anchor.blockId);
	const last = projection.blocks.get(focus.blockId);
	if (!first || !last) return null;
	const a = Math.min(first.end, first.start + anchor.offset);
	const b = Math.min(last.end, last.start + focus.offset);
	return { start: Math.min(a, b), end: Math.max(a, b) };
}

export function getSelection(editor: Editor, projection: Projection) {
	const selection = editor.selection;
	if (selection?.type === "block") {
		const image = projection.images.find(
			(item) => item.id === selection.head,
		);
		if (image) return { start: image.start, end: image.start + 1 };
	}
	const range =
		selection?.type === "text"
			? toNativeRange(projection, selection.anchor, selection.focus)
			: null;
	return range ?? { start: 0, end: 0 };
}

// only the multiplayer extension provides this controller
export const getPeerSource = (editor: Editor) =>
	editor.facet(multiplayerControllerFacet) as PeerSource | null;

export function getCursors(peers: PeerSource | null, projection: Projection) {
	const cursors: Array<NativeRange & { color: string }> = [];
	for (const { cursor, selection, user } of peers?.getPeers() ?? []) {
		const text = selection?.kind === "text" ? selection : null;
		const anchor = text?.anchor ?? cursor;
		const focus = text?.head ?? cursor;
		const range =
			anchor && focus && toNativeRange(projection, anchor, focus);
		if (range) cursors.push({ ...range, color: user.color ?? "#3166CF" });
	}
	return cursors;
}
