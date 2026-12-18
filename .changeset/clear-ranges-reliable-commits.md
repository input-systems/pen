---
"@input/pen-types": patch
"@input/pen-yjs": patch
"@input/pen-core": patch
"@input/pen-dom": patch
"@input/pen-react": patch
"@input/pen-vue": patch
"@input/pen-shortcuts": patch
"@input/pen-search": patch
"@input/pen-tools": patch
"@input/pen-ai": patch
"@input/pen-ingest": patch
"@input/pen-undo": patch
"@input/pen-test": patch
"@input/pen-bench": patch
---

Preserve mentions, formatting and anchors when replacing selections across blocks. Use logical positions consistently for reading, copying, formatting, matching and rewriting content. Expose range slices and inline text runs to hosts. Decline unsupported block replacements over text without deleting the selection.

Keep commit notifications and unaffected extension values working when a computed provider fails. Resolve presets once with the effective document profile. Honor host command and shortcut priorities, and restore editor clipboard settings when a renderer releases its overrides.

Activate table cells once on Enter, F2 or double-click. Keep mark expansion consistent between keyboard input and headless commands. Simplify test fixtures, undo listeners and internal types.

Typing over a selection deletes and then inserts, so suggest mode stages the new text before the struck text and input rules fire as they do at a caret. A container kept for its unselected children loses only the selected text, and deleting a range between two non-text blocks clears the selection. Loading an older document no longer emits a commit against the previous one, and search offsets stay correct after decomposed Hangul without `Intl.Segmenter`.

Run AI inline undo and redo before document history. Keep follow-up replacements working after a turn is accepted, re-anchor follow-up rewrites on where the previous reply landed, keep a moved mention's pending suggestion from duplicating it on reject, and finish text-lane edits that could not land as errors.

Keep regex anchors and lookarounds from matching at inline atoms. Drop pasted inline nodes the schema does not register instead of formatting the next character. Let host `pen.toggleMark` handlers claim mark shortcuts in table cells, let `toggleInlineMark` and `setInlineMark` run inside command handlers through core's new `toggleSelectionMark`, and close a controlled slash menu when a confirm finds its trigger gone.

Breaking: no
