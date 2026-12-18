import {
	assetProviderFacet,
	buildTableChildren,
	clipboardFacet,
	getTextSelectionSlices,
	isCollapsed,
	sliceInlineDeltas,
} from "@input/pen-core";
import type { AssetProvider, Editor, Unsubscribe } from "@input/pen-types";
import type { FieldEditorTransferController } from "./controller";
import type { PasteImporters } from "../types/paste";
import { executeTransfer } from "./transfer";
import { type PenBlock } from "../utils/clipboardPayload";
import {
	deltasToPlainText,
	serializeDeltasToFormat,
	writePenClipboard,
} from "../utils/clipboardSerialization";
import { resolveEditorUrl } from "../security/resolveEditorUrl";

type PasteInputEvent = InputEvent & {
	dataTransfer?: DataTransfer | null;
};

/**
 * Overlay host keys until cleanup (R8). Explicit assets take priority over
 * importers.assets. An HTML fallback only fills an otherwise missing key.
 */
export function bindEditorPaste(
	editor: Editor,
	options: {
		importers?: PasteImporters;
		assets?: AssetProvider;
		fallbackHtml?: PasteImporters["html"];
	},
): Unsubscribe {
	const { importers, assets, fallbackHtml } = options;
	const { html, markdown, assets: importerAssets } = importers ?? {};
	const provider = assets ?? importerAssets;
	const { bindFacet } = editor.internals;
	if (!bindFacet) return () => {};
	let unbindImporters: Unsubscribe | undefined;
	if (html || markdown || importerAssets || fallbackHtml) {
		unbindImporters = bindFacet(clipboardFacet, (value) => {
			const table = pasteImporterTableFromFacet(value);
			const resolvedHtml = html ?? table.html ?? fallbackHtml;
			if (resolvedHtml === table.html && !markdown && !importerAssets) {
				return value;
			}
			const merged = { ...table };
			if (resolvedHtml) merged.html = resolvedHtml;
			if (markdown) merged.markdown = markdown;
			if (importerAssets) merged.assets = importerAssets;
			return merged;
		});
	}
	const unbindAssets =
		provider && bindFacet(assetProviderFacet, () => provider);
	return () => {
		unbindImporters?.();
		unbindAssets?.();
	};
}

export function getPasteImporters(editor: Editor): PasteImporters | undefined {
	const value = editor.facet(clipboardFacet);
	const table = pasteImporterTableFromFacet(value);
	if (!table.html && !table.markdown && !table.assets) {
		return undefined;
	}
	return table;
}

function pasteImporterTableFromFacet(value: unknown): PasteImporters {
	if (!value) {
		return {};
	}
	if (Array.isArray(value)) {
		const merged: PasteImporters = {};
		for (const entry of value) {
			if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
				continue;
			}
			Object.assign(merged, entry);
		}
		return merged;
	}
	if (typeof value === "object") {
		return value as PasteImporters;
	}
	return {};
}

// ── Paste entry points ──────────────────────────────────────

/**
 * Paste handler for `beforeinput` `insertFromPaste` events.
 */
export function handlePaste(
	event: InputEvent,
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	importers?: PasteImporters,
): void {
	const dataTransfer = (event as PasteInputEvent).dataTransfer ?? null;
	if (!dataTransfer) return;
	applyPasteFromDataTransfer(dataTransfer, editor, fieldEditor, importers);
}

/**
 * Paste handler for native `ClipboardEvent` (used by EditContext backend
 * and any path that doesn't get `beforeinput` `insertFromPaste`).
 */
export function handleClipboardPaste(
	event: ClipboardEvent,
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	importers?: PasteImporters,
): void {
	const dataTransfer = event.clipboardData;
	if (!dataTransfer) return;
	applyPasteFromDataTransfer(dataTransfer, editor, fieldEditor, importers);
}

// ── Paste pipeline ──────────────────────────────────────────

function applyPasteFromDataTransfer(
	dataTransfer: DataTransfer,
	editor: Editor,
	fieldEditor: FieldEditorTransferController,
	importers?: PasteImporters,
): void {
	void executeTransfer({
		source: "paste",
		editor,
		dataTransfer,
		fieldEditor,
		importers,
	});
}

// ── Copy ────────────────────────────────────────────────────

/**
 * Copy handler. Serializes selected content to the clipboard via
 * the synchronous ClipboardEvent.clipboardData API.
 *
 * For single-block partial text selections, copies only the selected
 * text (not the whole block) and marks it as `isPartial` so paste
 * knows to insert inline rather than create a new block.
 */
export function handleCopy(editor: Editor, event?: ClipboardEvent): void {
	const selection = editor.selection;
	const slices = copySlices(editor, selection);
	if (!slices.length) return;

	const htmlParts: string[] = [];
	const textParts: string[] = [];
	const penBlocks: PenBlock[] = [];

	for (const { block, from, to } of slices) {
		const isPartial = from > 0 || to < block.length();
		const deltas = isPartial
			? sliceInlineDeltas(block.inlineDeltas(), from, to)
			: block.inlineDeltas();
		if (selection?.type === "text" && slices.length === 1 && !deltas.length)
			return;

		const content = deltasToPlainText(deltas);
		const props = isPartial && slices.length === 1 ? {} : block.props;
		const children = buildTableChildren(block);
		const { type, id } = block;
		penBlocks.push({ type, props, content, deltas, isPartial, children });

		const serialize = editor.schema.resolve(type)?.serialize;
		if (serialize?.toHTML) {
			htmlParts.push(
				serialize.toHTML({
					id,
					type,
					props: admitHtmlBlockProps(editor, type, props),
					content: serializeDeltasToFormat(deltas, editor, "html"),
					children,
				}),
			);
		}
		const markdown = serialize?.toMarkdown?.({
			id,
			type,
			props,
			// Keep block and mark syntax in text/plain, with the atom’s text label (IOP8).
			content: serializeDeltasToFormat(
				deltas,
				editor,
				"markdown",
				"text",
			),
			children,
		});
		textParts.push(
			markdown || serializeDeltasToFormat(deltas, editor, "text"),
		);
	}

	writePenClipboard(
		penBlocks,
		htmlParts.join("\n"),
		textParts.join("\n"),
		event,
		editor,
	);
}

function copySlices(editor: Editor, selection: Editor["selection"]) {
	if (!selection || selection.type === "cell") return [];
	if (selection.type === "text") {
		return isCollapsed(selection)
			? []
			: getTextSelectionSlices(editor, selection);
	}
	return editor
		.getSelectedBlocks()
		.map((block) => ({ block, from: 0, to: block.length() }));
}

function admitHtmlBlockProps(
	editor: Editor,
	blockType: string,
	props: Record<string, unknown>,
): Record<string, unknown> {
	if (blockType !== "image") {
		return props;
	}
	const src = resolveEditorUrl(editor, props.src, "image");
	if (src === null) {
		const admitted = { ...props };
		delete admitted.src;
		return admitted;
	}
	return { ...props, src };
}

// ── Cut ─────────────────────────────────────────────────────

export function handleCut(editor: Editor, event?: ClipboardEvent): void {
	handleCopy(editor, event);
	editor.undoManager.stopCapturing();
	editor.deleteSelection();
}
