import {
	buildMergeBlocksRecipe,
	buildSplitBlockRecipe,
	clipboardFacet,
	convertBlockOps,
	inlineContentToOps,
	spliceDeleteOp,
	urlPolicy,
	urlPolicyFacet,
	usesInlineTextSelection,
	type PendingBlock,
} from "@input/pen-core";
import {
	generateId,
	type DocumentOp,
	type Editor,
	type Point,
} from "@input/pen-types";
import {
	inlineLabel,
	toPenRange,
	type Projection,
	type NativeRange,
} from "./projection";

export interface NativePaste {
	plain: string;
	html?: string;
	/** A selection previously copied in this process, never read from a public pasteboard type. */
	content?: string;
}

const escape = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");

function markedHTML(
	editor: Editor,
	text: string,
	attributes?: Record<string, unknown>,
) {
	let html = escape(text);
	for (const [mark, value] of Object.entries(attributes ?? {})) {
		if (!value) continue;
		let props =
			typeof value === "object" ? (value as Record<string, unknown>) : {};
		if (mark === "link") {
			const policy = editor.facet(urlPolicyFacet) ?? urlPolicy;
			const href = policy.resolve(props.href, "link");
			if (href === null) continue;
			props = { ...props, href };
		}
		if (
			(mark === "textColor" || mark === "backgroundColor") &&
			!/^[#\w(),.% -]+$/.test(String(props.color))
		)
			continue;
		html =
			editor.schema
				.resolveInline(mark)
				?.serialize.toHTML?.(html, props) ?? html;
	}
	return html;
}

function blockTag(type: string, level: unknown) {
	switch (type) {
		case "heading":
			return "h" + Math.min(6, Math.max(1, Number(level) || 1));
		case "blockquote":
			return "blockquote";
		case "codeBlock":
			return "pre";
		default:
			return "p";
	}
}

// Keep the rich payload in the selected frame so UIKit copy is synchronous.
export function copySelection(
	editor: Editor,
	projection: Projection,
	range: NativeRange,
) {
	if (range.start === range.end || !toPenRange(projection, range)) return;
	const blocks: PendingBlock[] = [];
	const html: string[] = [];
	const plain: string[] = [];
	let openList: "ol" | "ul" | null = null;
	for (const row of projection.blocks.values()) {
		if (row.end < range.start || range.end < row.start) continue;
		const block = editor.getBlock(row.id);
		if (!block || block.type === "image") return;
		const segments: NonNullable<PendingBlock["segments"]> = [];
		let at = row.start;
		let line = "";
		let markup = "";
		for (const { insert, attributes } of block.inlineDeltas()) {
			const from = at;
			at += typeof insert === "string" ? insert.length : 1;
			if (from >= range.end) break;
			if (at <= range.start) continue;
			let text: string;
			if (typeof insert === "string") {
				text = insert.slice(
					Math.max(0, range.start - from),
					range.end - from,
				);
				segments.push({ type: "text", text, attributes });
			} else {
				text = inlineLabel(editor, insert).text;
				segments.push({
					type: "node",
					nodeType: insert.type,
					props: insert.props,
					attributes,
				});
			}
			line += text;
			markup += markedHTML(editor, text, attributes);
		}
		const { level, indent, textAlignment } = block.props;
		blocks.push({
			type: block.type,
			props: { level, indent, textAlignment },
			segments,
		});
		plain.push(line);
		const list =
			block.type === "bulletListItem"
				? "ul"
				: block.type === "numberedListItem"
					? "ol"
					: null;
		if (openList !== list) {
			if (openList) html.push(`</${openList}>`);
			if (list) html.push(`<${list}>`);
			openList = list;
		}
		const tag = list ? "li" : blockTag(block.type, level);
		const align =
			textAlignment === "center" || textAlignment === "right"
				? ` style="text-align:${textAlignment}"`
				: "";
		html.push(`<${tag}${align}>${markup}</${tag}>`);
	}
	if (openList) html.push(`</${openList}>`);
	if (!blocks.length) return;
	return {
		plain: plain.join("\n"),
		html: '<meta charset="utf-8">' + html.join(""),
		content: JSON.stringify(blocks),
	};
}

export function readPaste(editor: Editor, paste: NativePaste): PendingBlock[] {
	try {
		const parsed: unknown = paste.content
			? JSON.parse(paste.content)
			: paste.html
				? editor.facet(clipboardFacet).html?.parse?.(paste.html, editor)
				: undefined;
		if (parsed instanceof Promise) {
			// Native input is sequenced synchronously. An asynchronous importer cannot replace a later selection.
			void parsed.catch(() => undefined);
			return [];
		}
		if (!Array.isArray(parsed)) return [];
		const blocks = (parsed as PendingBlock[]).filter((block) =>
			usesInlineTextSelection(editor.schema.resolve(block.type)),
		);
		for (const block of blocks) {
			if (block.children?.length) return [];
			for (const segment of block.segments ?? []) {
				// External HTML cannot introduce app-specific nodes such as contacts.
				if (
					segment.type === "node" &&
					(!paste.content ||
						editor.schema.resolveInline(segment.nodeType)?.kind !==
							"node")
				)
					return [];
			}
		}
		return blocks.length === 1 && !length(blocks[0]!) ? [] : blocks;
	} catch {
		return [];
	}
}

function length(block: PendingBlock) {
	return block.segments?.length
		? block.segments.reduce(
				(sum, segment) =>
					sum + (segment.type === "text" ? segment.text.length : 1),
				0,
			)
		: (block.content?.length ?? 0);
}

/** Replace a projected range in one undo step. Keep the unselected ends of both boundary blocks. */
export function insertBlocks(
	editor: Editor,
	anchor: Point,
	focus: Point,
	blocks: PendingBlock[],
	rich: boolean,
) {
	const first = blocks[0];
	const start = editor.getBlock(anchor.blockId);
	const end = editor.getBlock(focus.blockId);
	if (
		!first ||
		!start ||
		!end ||
		start.type === "image" ||
		end.type === "image"
	)
		return false;
	const order = editor.documentState.preorderBlockIds();
	const middle = order.slice(
		order.indexOf(start.id) + 1,
		order.indexOf(end.id),
	);
	const ops: DocumentOp[] = middle.map((blockId) => ({
		type: "delete-block",
		blockId,
	}));
	const last = blocks.length > 1 ? blocks[blocks.length - 1] : undefined;
	const tail = start.id === end.id ? generateId() : end.id;
	const split =
		last && start.id === end.id
			? buildSplitBlockRecipe({
					block: start,
					offset: focus.offset,
					newBlockId: tail,
				})
			: null;
	const merge =
		!last && start.id !== end.id
			? buildMergeBlocksRecipe({ target: start, source: end })
			: null;
	if (split) ops.unshift(...split.ops);
	if (merge) ops.push(...merge.ops);
	if (start.id !== end.id && last)
		ops.push(spliceDeleteOp(end.id, 0, focus.offset));
	const deletionEnd =
		start.id === end.id
			? focus.offset
			: start.length() + (merge ? focus.offset : 0);
	ops.push(
		spliceDeleteOp(start.id, anchor.offset, deletionEnd - anchor.offset),
	);
	if (
		rich &&
		anchor.offset === 0 &&
		(last || focus.offset === end.length())
	) {
		ops.push(
			...convertBlockOps(editor, {
				blockId: start.id,
				newType: first.type,
				newProps: first.props,
			}),
		);
	}
	ops.push(...inlineContentToOps(first, start.id, anchor.offset));
	if (last) {
		const parentId = editor.documentState.parentOf(start.id);
		const parent = parentId ? { parentId } : {};
		if (rich && focus.offset === end.length()) {
			// A split tail has no live handle yet. Inherit the original end's container.
			for (const op of convertBlockOps(editor, {
				blockId: end.id,
				newType: last.type,
				newProps: last.props,
			})) {
				if (op.type === "set-props") ops.push({ ...op, blockId: tail });
			}
		} else if (split)
			ops.push({
				type: "set-props",
				blockId: tail,
				props: { ...start.props },
			});
		ops.push(...inlineContentToOps(last, tail));
		for (const block of blocks.slice(1, -1)) {
			const id = generateId();
			ops.push(
				{
					type: "insert-block",
					blockId: id,
					blockType: block.type,
					props: { ...block.props, ...parent },
					position: { before: tail },
				},
				...inlineContentToOps(block, id),
			);
		}
	}
	editor.apply(ops, {
		origin: "user",
		structural: split?.structural ?? merge?.structural,
		undoGroup: rich,
	});
	const caret = last
		? { blockId: tail, offset: length(last) }
		: { blockId: start.id, offset: anchor.offset + length(first) };
	editor.selectTextRange(caret, caret, { origin: "keyboard" });
	return true;
}
