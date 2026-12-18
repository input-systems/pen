import { DATA_ATTRS } from "../utils/dataAttributes";

/**
 * Tokens the editor-chrome sheet reads. The host sets colors on any ancestor.
 * The vanilla tree sets the height estimate on each interior chunk.
 */
export const EDITOR_CHROME_CUSTOM_PROPERTIES = {
	focusRing: "--pen-focus-ring",
	placeholderColor: "--pen-placeholder-color",
	chunkHeight: "--pen-chunk-height",
} as const;

const EDITOR_CHROME_STYLE_ID = "pen-editor-chrome";

/**
 * Default editor-field chrome (HOST6).
 *
 * Shipped as text rather than a `.css` file on purpose: every published
 * package declares `sideEffects: false` (API7), which lets a bundler drop a
 * bare `import "…/editor.css"`, and a stylesheet that a bundler is entitled
 * to discard is not a contract. Text can be adopted deliberately —
 * `adoptEditorChrome()`, `adoptedStyleSheets`, a `<style>` element, or a
 * build step.
 *
 * Selectors and theme properties are interpolated from the vocabulary, so a
 * renamed attribute or token cannot leave the sheet pointing at a name
 * nothing emits.
 *
 * This is the golden-path sheet, not a required one. `PenEditor`,
 * `EditorRoot`, and `mountEditor` adopt it by default. Pass `chrome={false}`
 * for the unstyled HOST6 path: empty inline content stays zero-width, and
 * the UA focus ring is the AX5 signal.
 *
 * The root rule positions the root as the overlay layer's containing block
 * (OV2) at zero specificity, so any host rule wins. Without the sheet the
 * overlay sets the same value inline on a static root.
 *
 * SCALE6: the chunk rule makes each chunk of top-level blocks its own paint
 * layer, so a keystroke pre-paints and repaints its chunk rather than the
 * document's one layer. Zero specificity, like the root rule: any host rule
 * wins.
 *
 * SCALE7: let the browser skip layout of distant chunks. The first and last
 * keep their natural size at both ends of the scroll range. A focused chunk
 * stays uncontained so field chrome can paint beyond its edges. Keep intrinsic
 * sizing on it through focus changes so the browser remembers resizes and
 * doesn't shift the newly clicked block on blur. Allow the AX5 outline plus
 * its offset at the clip edge. Until the browser remembers a size, use the
 * estimate from the two ends or reserve two lines per element after a split.
 *
 * SCALE6: the blocks-host rule gives the document the line breaking a
 * browser gives an editing host (`overflow-wrap: break-word`,
 * `-webkit-line-break: after-white-space`), so making the blocks host the
 * expanded editing host, or a field the contenteditable backend's host,
 * changes no inherited layout property. Without it, every cross-block
 * selection relaid out the whole document on the way in and again on the way
 * out, and text could rewrap the moment it became editable. Zero specificity:
 * any host rule wins.
 *
 * The sheet carries no CSS comments: it ships as text in every bundle, so its
 * commentary lives here.
 */
export const PEN_EDITOR_CHROME_STYLESHEET = `
:where([${DATA_ATTRS.editorRoot}]) {
	position: relative;
}

:where([${DATA_ATTRS.editorBlocksHost}]) {
	overflow-wrap: break-word;
	-webkit-line-break: after-white-space;
}

:where([${DATA_ATTRS.blockChunk}]) {
	position: relative;
}

@media screen {
	@supports (content-visibility: auto) and (contain-intrinsic-block-size: auto 1lh) and (overflow-clip-margin: 4px) {
		:where([${DATA_ATTRS.deferChunkLayout}] > [${DATA_ATTRS.blockChunk}]:not(:first-child, :last-child)) {
			content-visibility: auto;
			contain-intrinsic-block-size: auto var(${EDITOR_CHROME_CUSTOM_PROPERTIES.chunkHeight}, 128lh);
			overflow-clip-margin: 4px;
		}

		:where([${DATA_ATTRS.deferChunkLayout}] > [${DATA_ATTRS.blockChunk}]:focus-within) {
			content-visibility: visible;
		}
	}
}

[${DATA_ATTRS.inlineContent}] {
	display: block;
	width: 100%;
	min-height: 1em;
}

[${DATA_ATTRS.editorRoot}],
[${DATA_ATTRS.editorBlocksHost}],
[${DATA_ATTRS.editorBlock}],
[${DATA_ATTRS.inlineContent}] {
	outline: none;
}

[${DATA_ATTRS.inlineContent}]:focus-visible {
	outline: 2px solid var(${EDITOR_CHROME_CUSTOM_PROPERTIES.focusRing}, Highlight);
	outline-offset: 2px;
}

[${DATA_ATTRS.inlineContent}][${DATA_ATTRS.placeholderVisible}]::before {
	content: attr(data-placeholder);
	color: var(${EDITOR_CHROME_CUSTOM_PROPERTIES.placeholderColor}, GrayText);
	pointer-events: none;
	position: absolute;
	white-space: nowrap;
}
`;

/**
 * Adopt {@link PEN_EDITOR_CHROME_STYLESHEET} into `doc` once, refcounted.
 * Returns a release function; the last release removes the style element.
 *
 * HOST2: browser access stays inside this function, not at module scope.
 */
export function adoptEditorChrome(doc: Document): () => void {
	let styleElement = doc.getElementById(
		EDITOR_CHROME_STYLE_ID,
	) as HTMLStyleElement | null;

	if (!styleElement) {
		styleElement = doc.createElement("style");
		styleElement.id = EDITOR_CHROME_STYLE_ID;
		styleElement.textContent = PEN_EDITOR_CHROME_STYLESHEET;
		doc.head.appendChild(styleElement);
	}

	const nextRefCount = Number(styleElement.dataset.refCount ?? "0") + 1;
	styleElement.dataset.refCount = String(nextRefCount);

	return () => {
		const currentRefCount =
			Number(styleElement.dataset.refCount ?? "1") - 1;
		if (currentRefCount <= 0) {
			styleElement.remove();
			return;
		}
		styleElement.dataset.refCount = String(currentRefCount);
	};
}
