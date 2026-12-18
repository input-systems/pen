export function CommandsPage() {
	return (
		<>
			<h1>Commands and keymaps</h1>
			<p>
				Every built-in editing action is a named <code>Command</code>{" "}
				with a typed parameter. Handlers live on a registry. Keymaps,
				menus, and tests are supposed to dispatch those names instead of
				reimplementing Enter or Backspace. Contracts are{" "}
				<code>Command</code>, <code>CommandHandler</code>, and{" "}
				<code>CommandHandlerProvider</code> on{" "}
				<code>@input/pen-types</code>. The design record is{" "}
				<code>spec/rules/commands.md</code>.
			</p>
			<p>
				<code>Editor</code> has no <code>dispatch</code> or{" "}
				<code>canDispatch</code> method. <code>createEditor</code>{" "}
				installs the built-in handlers. Hosts reach the registry with{" "}
				<code>getCommandRegistry(editor)</code>. The command tokens,
				<code>defineCommand</code>, <code>commandHandler</code>, and{" "}
				<code>createCommandRegistry</code> export from{" "}
				<code>@input/pen-core</code>.
			</p>

			<h2>Command registry</h2>
			<p>
				<code>createEditor</code> combines built-in and extension
				handlers in <code>commandsFacet</code> (
				<code>pen.commands</code>). The installed registry reads that
				table on every dispatch and probe. It sends edits and selection
				changes back to the editor.
			</p>
			<pre>
				<code>{`import { getCommandRegistry, insertText } from "@input/pen-core";
import { createEditor } from "@input/pen";

const editor = createEditor();
const blockId = editor.firstBlock()?.id ?? "";
editor.selectText(blockId, 0, 0);

const registry = getCommandRegistry(editor);
registry?.dispatch(insertText, { text: "Hello" });`}</code>
			</pre>
			<p>
				For an isolated registry, pass an explicit list of providers to{" "}
				<code>createCommandRegistry</code>. It records the intents and
				calls the supplied <code>apply</code> and{" "}
				<code>setSelection</code> callbacks.
			</p>

			<h2>Dispatch and precedence</h2>
			<p>
				<code>registry.dispatch(command, param, context?)</code> walks
				handlers for that <code>command.name</code> and returns{" "}
				<code>true</code> on the first non-<code>false</code> result. No
				handler, or every handler returning <code>false</code>, is a
				miss: <code>false</code>, no diagnostic. Precedence is{" "}
				<code>highest</code>, <code>high</code>, <code>default</code>,{" "}
				<code>low</code>, <code>lowest</code>, then registration order.
				Built-ins register at <code>default</code>.
			</p>
			<p>A handler result is one of:</p>
			<ul>
				<li>
					<code>false</code> — miss; the next handler runs
				</li>
				<li>
					<code>true</code> — handled; the handler already used public
					editor APIs
				</li>
				<li>
					<code>{"{ ops, options? }"}</code> — one <code>apply</code>.
					Origin is <code>context.origin ?? "user"</code>, then the
					result&apos;s <code>options</code>
				</li>
				<li>
					<code>{"{ selection }"}</code> — one selection write. Origin
					is <code>keyboard</code> when{" "}
					<code>context.fromKeymap</code> is set, otherwise{" "}
					<code>programmatic</code>
				</li>
			</ul>
			<p>
				A handler that calls <code>editor.apply</code> and then returns
				ops emits <code>command-double-effect</code> and still counts as
				handled. Dispatch is synchronous. A nested <code>dispatch</code>{" "}
				queues and runs after the current one; the outer call still
				returns the outer result.
			</p>
			<p>
				<code>canDispatch</code> runs the same handlers on a probe
				editor whose <code>apply</code> and selection writes are no-ops.
				It is <code>true</code> when some handler would not miss. Use it
				to ask; use <code>dispatch</code> to commit.
			</p>

			<h2>Registering or overriding</h2>
			<p>
				Use <code>defineCommand(name)</code> for a new command. To
				override an existing command, register a handler on its token in
				an extension. This example inserts a separator on Enter in a
				heading. Returning <code>false</code> leaves other blocks to the
				built-in handler.
			</p>
			<pre>
				<code>{`import {
  commandHandler,
  defineExtension,
  getCommandRegistry,
  splitBlock,
} from "@input/pen-core";
import { createEditor } from "@input/pen";

const headingSeparator = defineExtension({
  name: "heading-separator",
  facets: [
    commandHandler(splitBlock, (editor) => {
      const selection = editor.selection;
      if (selection?.type !== "text") return false;
      const block = editor.getBlock(selection.focus.blockId);
      if (block?.type !== "heading") return false;
      editor.replaceSelection(" | ");
      return true;
    }, "high"),
  ],
});

const editor = createEditor({ extensions: [headingSeparator] });
const registry = getCommandRegistry(editor);
registry?.dispatch(splitBlock, undefined);`}</code>
			</pre>

			<h2>Built-in catalog</h2>
			<p>
				<code>pen.caretUp</code> and <code>pen.caretDown</code> need
				geometry that core, being headless, does not have: register{" "}
				<code>setVerticalCaretMeasure</code> after{" "}
				<code>createEditor</code> to get real column-preserving motion.
				Without it they still cross block boundaries logically, and a
				mid-block press is a handled no-op that emits{" "}
				<code>caret-geometry-unavailable</code> rather than failing
				silently.
			</p>
			<table>
				<caption>
					Caret and selection. Param is {`{ extend }`} unless noted.
				</caption>
				<thead>
					<tr>
						<th>Name</th>
						<th>Token</th>
						<th>Notes</th>
					</tr>
				</thead>
				<tbody>
					<tr>
						<td>
							<code>pen.caretLeft</code> /{" "}
							<code>pen.caretRight</code>
						</td>
						<td>
							<code>caretLeft</code> / <code>caretRight</code>
						</td>
						<td>
							Grapheme step; atom-adjacent select; block-boundary
							T4.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.caretUp</code> /{" "}
							<code>pen.caretDown</code>
						</td>
						<td>
							<code>caretUp</code> / <code>caretDown</code>
						</td>
						<td>
							Geometry via <code>setVerticalCaretMeasure</code>;
							goalX preserved. Without it: logical cross at a
							block edge, diagnostic no-op mid-block.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.caretLineStart</code> /{" "}
							<code>pen.caretLineEnd</code>
						</td>
						<td>
							<code>caretLineStart</code> /{" "}
							<code>caretLineEnd</code>
						</td>
						<td>
							Offset 0 / logical length of the focus block. Visual
							line-box edges need geometry that is not here yet.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.caretBlockStart</code> /{" "}
							<code>pen.caretBlockEnd</code>
						</td>
						<td>
							<code>caretBlockStart</code> /{" "}
							<code>caretBlockEnd</code>
						</td>
						<td>Same offsets. Unbound by default.</td>
					</tr>
					<tr>
						<td>
							<code>pen.caretDocStart</code> /{" "}
							<code>pen.caretDocEnd</code>
						</td>
						<td>
							<code>caretDocStart</code> /{" "}
							<code>caretDocEnd</code>
						</td>
						<td>First / last normal position in document order.</td>
					</tr>
					<tr>
						<td>
							<code>pen.caretWordLeft</code> /{" "}
							<code>pen.caretWordRight</code>
						</td>
						<td>
							<code>caretWordLeft</code> /{" "}
							<code>caretWordRight</code>
						</td>
						<td>
							<code>Intl.Segmenter</code> word boundaries.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.selectAll</code>
						</td>
						<td>
							<code>selectAll</code>
						</td>
						<td>
							<code>SelectAllBehavior | undefined</code>. Use{" "}
							<code>block-first</code> or{" "}
							<code>document-first</code> to choose the first step
							of T1.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.selectBlock</code>
						</td>
						<td>
							<code>selectBlock</code>
						</td>
						<td>
							<code>{"{ blockId }"}</code>
						</td>
					</tr>
				</tbody>
			</table>
			<table>
				<caption>Text</caption>
				<thead>
					<tr>
						<th>Name</th>
						<th>Token</th>
						<th>Param</th>
					</tr>
				</thead>
				<tbody>
					<tr>
						<td>
							<code>pen.insertText</code>
						</td>
						<td>
							<code>insertText</code>
						</td>
						<td>
							<code>{"{ text }"}</code>
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.deleteBackward</code> /{" "}
							<code>pen.deleteForward</code>
						</td>
						<td>
							<code>deleteBackward</code> /{" "}
							<code>deleteForward</code>
						</td>
						<td>
							<code>{`{ granularity: "grapheme" | "word" | "line" }`}</code>
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.insertLineBreak</code>
						</td>
						<td>
							<code>insertLineBreak</code>
						</td>
						<td>
							<code>void</code>. Inserts <code>{"\\n"}</code>.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.splitBlock</code>
						</td>
						<td>
							<code>splitBlock</code>
						</td>
						<td>
							<code>void</code>. Split, list continuation,
							empty-list convert, heading → paragraph.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.indent</code> / <code>pen.outdent</code>
						</td>
						<td>
							<code>indent</code> / <code>outdent</code>
						</td>
						<td>
							<code>void</code>
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.toggleMark</code>
						</td>
						<td>
							<code>toggleMark</code>
						</td>
						<td>
							<code>{"{ mark; value? }"}</code>. Collapsed caret
							misses (no pending-mark host).
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.convertBlock</code>
						</td>
						<td>
							<code>convertBlock</code>
						</td>
						<td>
							<code>{"{ blockId; newType; newProps? }"}</code>.
							Unbound. Unknown types emit{" "}
							<code>invalid-block-type</code>.
						</td>
					</tr>
				</tbody>
			</table>
			<table>
				<caption>Structure, table, history</caption>
				<thead>
					<tr>
						<th>Name</th>
						<th>Token</th>
						<th>Notes</th>
					</tr>
				</thead>
				<tbody>
					<tr>
						<td>
							<code>pen.moveBlockUp</code> /{" "}
							<code>pen.moveBlockDown</code>
						</td>
						<td>
							<code>moveBlockUp</code> /{" "}
							<code>moveBlockDown</code>
						</td>
						<td>
							<code>{"{ blockId? }"}</code>. First / last sibling
							is a miss. Unbound.
						</td>
					</tr>
					<tr>
						<td>
							<code>pen.duplicateBlock</code>
						</td>
						<td>
							<code>duplicateBlock</code>
						</td>
						<td>Copy after the original. Unbound.</td>
					</tr>
					<tr>
						<td>
							<code>pen.deleteBlock</code>
						</td>
						<td>
							<code>deleteBlock</code>
						</td>
						<td>
							Last remaining block becomes an empty paragraph.
							Unbound.
						</td>
					</tr>
					<tr>
						<td>
							<code>table.cellNext</code> /{" "}
							<code>table.cellPrev</code> /{" "}
							<code>table.cellDown</code>
						</td>
						<td>
							<code>tableCellNext</code> /{" "}
							<code>tableCellPrev</code> /{" "}
							<code>tableCellDown</code>
						</td>
						<td>
							Linear cell step; clamp at the edge. Keymap{" "}
							<code>context: &quot;cell&quot;</code>.
						</td>
					</tr>
					<tr>
						<td>
							<code>table.escapeGrid</code>
						</td>
						<td>
							<code>tableEscapeGrid</code>
						</td>
						<td>Leave cell selection. Unbound.</td>
					</tr>
					<tr>
						<td>
							<code>history.undo</code> /{" "}
							<code>history.redo</code>
						</td>
						<td>
							<code>historyUndo</code> / <code>historyRedo</code>
						</td>
						<td>
							Calls the undo controller /{" "}
							<code>editor.undoManager</code>. Without{" "}
							<code>undoExtension</code> /{" "}
							<code>defaultPreset()</code> that manager is an
							inert stub: <code>canUndo()</code> is{" "}
							<code>false</code>, <code>undo()</code> does
							nothing, no error.
						</td>
					</tr>
				</tbody>
			</table>
			<p>
				Do not invent catalog names for field-editor helpers (
				<code>applyListInputRule</code>,{" "}
				<code>handleFieldEditorKeyDown</code>, and the rest). Those are
				not commands.
			</p>

			<h2>Keymaps</h2>
			<p>
				The platform keymap comes from{" "}
				<code>resolveDefaultKeymap(platform)</code> in{" "}
				<code>@input/pen-core</code>: each row is a key string, a{" "}
				<code>Command</code> token, an optional param, and an optional
				context (<code>text</code> / <code>cell</code> /{" "}
				<code>block</code> / <code>any</code>). Shared rows use{" "}
				<code>Mod</code>, rewritten to <code>Meta</code> on macOS and{" "}
				<code>Ctrl</code> on Windows and Linux. Word / line / document
				chords are platform-specific. Unbound by default:{" "}
				<code>pen.caretBlockStart</code>, <code>pen.caretBlockEnd</code>
				, <code>pen.convertBlock</code>, the four structure commands,
				and <code>table.escapeGrid</code>.
			</p>
			<pre>
				<code>{`import {
  defineExtension,
  keymapFacet,
  resolveDefaultKeymap,
} from "@input/pen-core";

const macos = resolveDefaultKeymap("macos");
const toggleBold = macos.find(
  (binding) => binding.command.name === "pen.toggleMark",
);

const hostKeys = defineExtension({
  name: "host-keys",
  facets: [
    keymapFacet.of(
      [{ key: "Mod-s", handler: () => true }],
      "high",
    ),
  ],
});

void toggleBold;
void hostKeys;`}</code>
			</pre>
			<p>
				Contribute a <code>KeyBinding[]</code> with{" "}
				<code>keymapFacet.of</code>. For a matching key, the field tries{" "}
				<code>highest</code>, <code>high</code> and <code>default</code>{" "}
				bindings first, then the platform keymap, then <code>low</code>{" "}
				and <code>lowest</code> bindings, then block-specific schema
				bindings. The first handler to return <code>true</code> wins.
				Select all, undo and redo follow this order even when the editor
				handles the shortcut on the document.
			</p>
			<p>
				A binding that delegates to a command can set{" "}
				<code>KeyBinding.command</code>. If that handler declines, the
				platform keymap skips that command to avoid a second dispatch.
				During composition, only Escape reaches the keymap. A visible
				inline completion gets the first chance to handle unmodified
				Tab.
			</p>
		</>
	);
}
