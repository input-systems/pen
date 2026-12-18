export function SelectionPage() {
	return (
		<>
			<h1>Selection model</h1>
			<p>
				Addressing is block-scoped. A point is{" "}
				<code>{"{ blockId, offset }"}</code> in that block&apos;s text
				domain. The editor holds one selection at a time. Hosts read and
				write it through <code>@input/pen-core</code>, not by inferring
				caret position from the DOM.
			</p>

			<h2>Selection kinds</h2>
			<p>
				<code>SelectionState</code> in <code>@input/pen-types</code> is
				one of:
			</p>
			<ul>
				<li>
					<strong>text</strong> — <code>anchor</code> and{" "}
					<code>focus</code> points. Read collapsed / multi-block /
					span through <code>isCollapsed(sel)</code>,{" "}
					<code>isMultiBlock(sel)</code>,{" "}
					<code>
						getSelectionBlockRange(editor.documentState, sel)
					</code>
					, and{" "}
					<code>selectionToRange(editor.documentState, sel)</code>{" "}
					from <code>@input/pen-core</code>.
				</li>
				<li>
					<strong>block</strong> — <code>blockIds</code>.
				</li>
				<li>
					<strong>cell</strong> — a table range: <code>blockId</code>{" "}
					plus <code>anchor</code> / <code>head</code> row-column
					pairs.
				</li>
				<li>
					<strong>app</strong> — <code>appId</code>.
				</li>
				<li>
					<strong>null</strong> — no selection.
				</li>
			</ul>

			<h2>Host writes</h2>
			<p>
				Offsets count UTF-16 code units and one position per inline
				node. A mention followed by <code>ABC</code> puts A at offset 1.{" "}
				<code>block.textContent()</code> omits the mention. For caret
				matching use <code>inlineLogicalText(block)</code>. For an
				excerpt, slice the inline content before projecting it to text.
			</p>
			<p>
				For search, <code>getInlineTextRuns(block)</code> returns text
				spans separated by inline nodes. Add each span’s{" "}
				<code>from</code> to both boundaries returned by{" "}
				<code>findLiteralTextRanges</code> to get block offsets, even
				when a folded match has a different length from its query.
			</p>
			<pre>
				<code>{`import { createEditor } from "@input/pen";
import { getTextSelectionSlices, sliceInlineDeltas } from "@input/pen-core";

const editor = createEditor();
const block = editor.firstBlock()!;
editor.selectText(block.id, 0, 0);
editor.replaceSelection("Hello world");
editor.selectText(block.id, 11, 6);

const selection = editor.getSelection();
if (selection?.type === "text") {
  const spans = getTextSelectionSlices(editor, selection);
  const fragments = spans.map(({ block, from, to }) =>
    sliceInlineDeltas(block.inlineDeltas(), from, to)
  );
  if (fragments.length === 1 && editor.getSelectedText() === "world") {
    editor.replaceSelection("Ada", { origin: "user" }); // "Hello Ada"
  }
}`}</code>
			</pre>
			<p>
				To plan a staged edit, call{" "}
				<code>replaceRangeOps(editor, selection, text)</code>. A valid{" "}
				<code>RangeReplaceResult</code> carries the operations, caret
				and optional structural metadata. Pass the metadata and your
				origin to <code>editor.apply</code> with the operations.
			</p>
			<p>
				Use <code>editor.selectTextRange(anchor, focus)</code> for a
				range across blocks. Both directions yield the same spans in
				document order. Empty endpoint spans preserve paragraph breaks.
				Use a string to replace a text selection. A block array requires
				a block selection.
			</p>

			<h2>DOM role</h2>
			<p>
				For table cells, <code>activateTableCell</code> from{" "}
				<code>@input/pen-dom</code> attaches the mounted field when
				available and otherwise activates the cell by row and column.
			</p>
			<p>
				<code>@input/pen-dom</code> maps pointer and IME input into
				logical selection and projects the logical record into the
				field. The field is a sensor and a display. Overlay carets are
				presentation; they are not a second source of truth.
			</p>
			<p>
				<code>affinity</code> records the visual side of an ambiguous
				caret. <code>goalX</code> keeps the horizontal position during
				vertical navigation. The selection authority owns both values.
				The rules for mapping and validating positions live in{" "}
				<code>spec/rules/selection.md</code>.
			</p>
		</>
	);
}
