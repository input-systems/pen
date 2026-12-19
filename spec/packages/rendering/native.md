# @input/pen-native

## Purpose

Project a Pen editor into one native text view. The editor owns the document, selection, and history. The view owns text input, composition, and drawing.

## Public surface

- `@input/pen-native` exports `createNativeSurface(editor, canEdit?)`, the native event types and formatting state. This entry can load without React, Expo, or a DOM.
- `@input/pen-native/react-native` exposes the Expo component `PenEditor`, its ref and props, and formatting types. Expo loads on the first native render so both entry points import in Node (HOST2).
- `ios/Package.swift` builds PenApple with UIKit alone. `PenEditorModule.swift` adapts its callbacks and methods to Expo.

## Dependencies And Boundaries

- The package depends on `@input/pen-core` and `@input/pen-types` only (API1). Like pen-dom, it reads collaborators through core's `multiplayerControllerFacet` instead of importing `@input/pen-multiplayer`.

## Runtime Model

- `projection.ts` turns the editable blocks into one UTF-16 string with styled runs, and maps native ranges to Pen points and back.
- Each image projects one UTF-16 object replacement character and its own block ID. The iOS binding accepts local file URLs from `assets.preview(src)` and never passes through document URLs. Photos and paste deliver temporary files through synchronous `assets.upload(file)`. Pen core applies the sources returned by `assets.resolve(ref)` as one edit. Optional `beginImport()` and `finishImport(committed)` callbacks bracket synchronous staging. The latter receives only accepted references, or an empty array after rejection. Hold and drag moves the block. Tap selects it for deletion. Imports, moves and deletions use user operations and participate in Pen history. Flush rejects during import. The host can observe loading through `onImageImportChange` and call `cancelImageImport()`. The binding tracks the range from before presenting Photos until cancellation or insertion. Edits before a pending range move it with the document. Overlapping edits cancel it. Paste skips non-image items before applying the 20-photo limit. A batch keeps readable images in order and reports partial failure once if any photo is unreadable or exceeds the limit. A failed local decode reports the document source to `onImagePreviewError` and waits for a new file.
- `pendingChanges.ts` keeps the text changes the view has not rendered and maps stale native input through them.
- `formatting.ts` reads the toolbar state, resolves marks toggled at a caret for the next typed text and converts blocks.
- `nativeSurface.ts` publishes frames, applies native input through the command registry, and acknowledges and flushes input. `PenEditor.tsx` binds it to the Expo view.
- PenApple splits the same way: `PenTextView` applies snapshots and sends `NativeInput` dictionaries, `PenEdit` diffs its text against the last sent text, `PenHistory` forwards UIKit undo, `PenStyles` and `PenDecorations` draw runs, markers and peer cursors.

## Editing contract

- The editor scrolls internally by default. With `scrollEnabled={false}`, UIKit measures the text at the host's width and the React Native binding applies its height. Switching back to internal scrolling restores the host's style on the mounted editor. The host owns keyboard insets and surrounding controls.
- In an embedded editor, focus, local typing, selection changes, acknowledged undo or redo and viewport resizing can reveal the caret in the nearest parent scroll view. A remote snapshot alone keeps the reading position. A new measurement cancels any retry for an older height. A drag or deceleration takes priority over a pending reveal.
- One surface binds one editor, one document scope and one native input. When the editor replaces its document, the old surface ignores further input and rejects flushes. Mount a new editor for the new document. The host subscribes to snapshots and reports rendered revisions, selection changes and replacement ranges. Offsets count UTF-16 units. Each projected inline atom occupies one unit and adjacent editable blocks have a newline between them.
- Native edits use the editor's command registry. A range spanning omitted structural content cannot delete that content. Updates that arrive before the view renders a frame map pending edits against the intervening document changes. When a commit changes both structure and text, surviving blocks retain their IDs and each block's text splices apply within it. Text a split or join moved whole maps to its new block (AN14), and a paragraph another writer moved keeps the input made in it. If a structural commit moves text to an unknown destination, the surface refuses input within that text and subsequent ranges based on the uncorrected view. The view can resume editing once it displays the correction.
- A `canEdit` callback, allowed by default, gates text replacements, history, formatting and flush when each arrives. The React Native binding always calls the latest one. Unsubscribing the final listener detaches the surface and cancels pending flushes. Queued input cannot edit a detached surface.
- Acknowledgments advance on refusals so the view can display the correction. A flush started before that correction was visible rejects. CRLF and CR paste as LF. Until the view renders the change, offsets still count the original UTF-16 units. Only a lone newline runs Enter's rules, and a handled Enter that exits an empty list remains a successful edit (I6). A replacement with several lines applies as one commit that keeps blank lines; new lines take the first line's type and the last line keeps the text after the range. `flush()` resolves once the frame acknowledging the input is rendered, to `true` when that frame holds a remote commit the view had not rendered when `flush()` was called. If the view skips the acknowledgment, the frame it draws in its place determines which remote commits count. Local input, selections and collaborator cursors never count. Its two-second deadline and detach cancellation start when `flush()` is called, before the view returns its sequence.
- Native text runs carry text alignment, foreground and background colors, and inline code. The React Native binding resolves palette names through the optional host `resolveColor` and converts React Native colors to CSS hex for UIKit. The optional `textStyle` supplies font, spacing, indentation and color defaults. A style-only update repaints the same revision without changing editor state. Dynamic Type and appearance changes refresh the view without acknowledging a new revision or interrupting composition. Selection-only frames reuse the existing marker and cursor layers.
- Moving equal-text paragraphs still changes the block identities at a native offset. Pending input follows the original block even when the projected text stays identical (C2).
- Empty blocks style their terminating newline. A final empty block has no newline, so the view uses its typing attributes at the caret. In an empty editor the placeholder follows the first insertion point, font and paragraph alignment. Markers stay outside the hint. The placeholder adds no characters to the document.
- Native list indentation uses Core's normalized depth (AX1), floored and capped at 10 by the projection. Headings use levels 1 through 6. An undecodable snapshot discards deferred frames, disables iOS editing and fails flush until a valid replacement at or above the latest accepted revision is displayed.
- The view displays marked text locally. It defers incoming frames until composition commits or is cancelled. A remounted view resumes from the surface's last acknowledged input sequence. The host awaits `flush()` before taking a final snapshot.
- Undo and redo share the native input sequence with edits and selections. UIKit posts its completion notifications once the matching Pen snapshot is visible. Collaborator cursors come from the multiplayer controller facet when the extension is installed. The React Native binding reports focus on mount, focus changes and focused detach (COL7). Providers, persistence, lifecycle and the formatting toolbar belong to the host (COL5).

## Verification

Run the native surface tests with Vitest; they sit in `src/__tests__` by behavior. CI runs `xcodebuild test -scheme PenApple` on an iPhone simulator for changes under `ios/`. These Swift Testing tests cover UIKit. The Expo adapter requires a separate app build. A physical iPhone requires an app-hosted test target.
