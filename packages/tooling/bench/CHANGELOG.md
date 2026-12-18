# @input/pen-bench

## 0.7.0

### Patch Changes

- [#165](https://github.com/input-systems/pen/pull/165) [`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0) Thanks [@krijnrijshouwer](https://github.com/krijnrijshouwer)! - Preserve mentions, formatting and anchors when replacing selections across blocks. Use logical positions consistently for reading, copying, formatting, matching and rewriting content. Expose range slices and inline text runs to hosts. Decline unsupported block replacements over text without deleting the selection.

  Keep commit notifications and unaffected extension values working when a computed provider fails. Resolve presets once with the effective document profile. Honor host command and shortcut priorities, and restore editor clipboard settings when a renderer releases its overrides.

  Activate table cells once on Enter, F2 or double-click. Keep mark expansion consistent between keyboard input and headless commands. Simplify test fixtures, undo listeners and internal types.

  Typing over a selection deletes and then inserts, so suggest mode stages the new text before the struck text and input rules fire as they do at a caret. A container kept for its unselected children loses only the selected text, and deleting a range between two non-text blocks clears the selection. Loading an older document no longer emits a commit against the previous one, and search offsets stay correct after decomposed Hangul without `Intl.Segmenter`.

  Run AI inline undo and redo before document history. Keep follow-up replacements working after a turn is accepted, re-anchor follow-up rewrites on where the previous reply landed, keep a moved mention's pending suggestion from duplicating it on reject, and finish text-lane edits that could not land as errors.

  Keep regex anchors and lookarounds from matching at inline atoms. Drop pasted inline nodes the schema does not register instead of formatting the next character. Let host `pen.toggleMark` handlers claim mark shortcuts in table cells, let `toggleInlineMark` and `setInlineMark` run inside command handlers through core's new `toggleSelectionMark`, and close a controlled slash menu when a confirm finds its trigger gone.

  Breaking: no

## 0.6.3

No changes in this release.

## 0.6.2

No changes in this release.

## 0.6.1

No changes in this release.

## 0.6.0

### Patch Changes

- 9355f96: `deltaStreamExtension()` carries core's `textStreamExtension()` facet, because its streaming target writes through `editor.openTextStream` (ST10). It registers no second extension name, so installing `textStreamExtension()` beside it is safe. `@input/pen-ai/stream` re-exports `textStreamExtension()`. The `@input/pen-bench` SCALE4 soak installs `textStreamExtension()` on the editor it streams into.

  Breaking: no

## 0.5.2

No changes in this release.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- c921845: Raise `engines.node` from `>=22` to `^22.22.2 || ^24.15.0 || >=26.0.0` (HOST3). `@input/pen-interop` sanitizes HTML through `isomorphic-dompurify` 4.3, which builds its Node window with jsdom 30, and jsdom 30 declares that range; `@input/pen`, `@input/pen-react`, and `@input/pen-vue` depend on interop, so the workspace-wide floor moves with it. Node 22 releases before 22.22.2, Node 24 releases before 24.15.0, and Node 23 and 25 are no longer supported.

  Breaking: yes — hosts running Node below 22.22.2, 24.0–24.14, or 23/25 must move to a supported Node line (^22.22.2, ^24.15.0 or >=26.0.0)

### Patch Changes

- 56b8dfc: Scale measurement and multi-peer test tooling.

  - `@input/pen-test` adds:
    - `createPeerHarness(n)`, with seeded delivery schedules (`PEER_SCHEDULES`, `runPeerSchedules`), `quiesce()` and an awareness relay. `createTwoPeerHarness()` is now its two-peer form and also destroys each `Y.Doc`.
    - The COL4 structural oracle (`findStructuralViolations`, `assertStructuralInvariants`).
    - `createScanProbe(editor)` for counting document reads.
    - The mixed 1k–50k block fixture (`generateMixedBlockSpecs`, `mixedFixtureOps` and related helpers).
  - `@input/pen-bench` adds:
    - A realistic SCALE3 variant with AI and search installed.
    - A synced-peer SCALE3 axis.
    - Structural-commit read gates.
    - Renderer rows in `ENVELOPE.md`, and a measured concurrent-peer row.
    - The envelope re-recorded on a quiet machine.
  - `bench:caches` fails on any diagnostic except `anchor-budget`.

  Breaking: no

## 0.2.14

## 0.2.13

## 0.2.12

## 0.2.11

## 0.2.10

## 0.2.9

## 0.2.8

## 0.2.7

## 0.2.6

### Patch Changes

- dcd1573: Republish the 0.2.4 train. Those tarballs shipped leftover 0.2.3 `dist/` (no rebuild before `pnpm release`), so `contentRole`, `getBlockContentRole`, and `getDocumentPlaceholderTargetBlockId` were in source and the changelog but not in the packages.

## 0.2.5

## 0.2.4

## 0.2.3

## 0.2.2

## 0.2.1

## 0.2.0

## 0.1.9

## 0.1.8

## 0.1.7

## 0.1.6

## 0.1.5

## 0.1.4

## 0.1.3

## 0.1.2

### Patch Changes

- 3f82c15: Updated playground hosting & docs

## 0.1.1

### Patch Changes

- 2f9bbe2: Stop the commit path from re-reading the whole document on every apply.

  Held Backspace felt slow because each keystroke cost time proportional to document size, not to the change (`spec/rules/scale.md` SCALE2). On the SCALE3 realistic-stack bench a keystroke took 0.48ms at 100 blocks and 3.76ms at 1000 — a 7.8× rise for 10× the blocks, so a held key on a large document fell behind auto-repeat. CPU profiling of a 2000-block backspace burst attributed the time to three whole-document passes, all on the per-commit path.

  `createBlockIndexSnapshotFromDocument` (36.6% of profiled time) rebuilt the block index from storage on every Yjs transaction, calling `toString()` on every block's `Y.Text` to recover lengths the commit already knew. The index now advances in place for a text-only commit, applying the splice lengths the change summary carries, and only re-reads the document when a commit changes structure — where the shape genuinely has to come from storage rather than from replayed summaries. The unused `apply(summary)` entry point that tried to replay structure into the index is gone rather than fixed; nothing called it, and reconstructing document shape from a summary is the thing this split is avoiding.

  The normalizer's pass index (40.2%) was discarded and rebuilt from `blockOrder` and every `children` array once per dirty block, then once more at the end of the pass. It is now invalidated where structure actually changes: `SchemaEngineImpl.notifyStructureChanged()`, called by the apply pipeline when it executes an `insert-block`, `delete-block`, or `move-block`, and by the change-summary installer when a remote or undo transaction moves `blockOrder` or a `children` array. That second caller is the one the engine cannot see for itself — normalization runs only inside a local apply, so a peer's structural edit would otherwise be invisible to the next pass's cached index.

  `reportUnknownBlocksInDocument` (8.3%) scanned every block and linearly compared its type against the registry to satisfy `spec/rules/durability.md` DUR3. Validation (PEN_APPLY_002) already rejects a local op carrying an unregistered type, so only a remote update or a load can introduce one, and either changes the block count. The scan is now gated on that count and skipped when it has not moved.

  Also short-circuits `affectedBlockIdsFromSummary`, which built a document-order rank map to sort a list that, on the common commit, holds one id.

  After the fix the same bench reads 0.04ms at 100 blocks and 0.06ms at 1000, and the direct backspace probe is 18.7× faster at 2000 blocks with per-block cost falling rather than flat. Every SCALE3 median now sits below the 0.5ms attribution floor, so a ratio between two of these points would be timer noise. The recorded baselines move and the gate becomes a flat 2ms, which is 4× the floor and below the 3.58–3.76ms the 1000-block rungs cost before the fix; the old 25–50ms slack was wide enough that a full return to per-document commit work would have passed. That leaves 33–50× headroom on this machine class, in the same range as the 10–52× the previous gates carried. The 100-block rung takes the same 2ms rather than something tighter: it cost 0.48ms before the fix, so any gate able to catch a regression there would sit under the attribution floor.

  `@input/pen-core` gains three regression tests that each fail when their own fix is reverted — incremental block lengths (observed through a merge's `joinOffset`), a remote structural change reaching the next local normalization, and an unknown type arriving by remote commit still raising DUR3's diagnostic.

## 0.1.0

### Minor Changes

- a022804: First public release. Performance benchmarks and budget baselines for Pen.

### Patch Changes

- e88ceeb: Remove leftover identity helpers, unused public aliases, and duplicated ingest-bound constants after the facet and empty-block migrations.
