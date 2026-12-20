import {
	applyImageEdit,
	clipboardFacet,
	placeBlocksAtCaret,
	urlPolicy,
	urlPolicyFacet,
	usesInlineTextSelection,
	type PendingBlock,
} from "@input/pen-core";
import { type Editor, type Point } from "@input/pen-types";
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
		const first = blocks[0];
		if (
			blocks.length === 1 &&
			!first?.content &&
			!first?.segments?.some(
				(segment) => segment.type === "node" || segment.text.length,
			)
		)
			return [];
		return blocks.map((block) => ({ ...block, props: block.props ?? {} }));
	} catch {
		return [];
	}
}

/** Replace a projected range in one undo step. Keep the unselected ends of both boundary blocks. */
export function insertBlocks(
	editor: Editor,
	anchor: Point,
	focus: Point,
	blocks: PendingBlock[],
) {
	if (
		editor.getBlock(anchor.blockId)?.type === "image" ||
		editor.getBlock(focus.blockId)?.type === "image"
	)
		return applyImageEdit(editor, { anchor, focus }, { blocks });
	const caret = placeBlocksAtCaret(editor, blocks, anchor, {
		undoGroup: false,
		end: focus,
	});
	if (caret?.offset === undefined) return false;
	const point = { blockId: caret.blockId, offset: caret.offset };
	editor.selectTextRange(point, point, { origin: "keyboard" });
	return true;
}
