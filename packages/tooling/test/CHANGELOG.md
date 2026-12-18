# @input/pen-test

## 0.7.0

### Patch Changes

- [#165](https://github.com/input-systems/pen/pull/165) [`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0) Thanks [@krijnrijshouwer](https://github.com/krijnrijshouwer)! - Preserve mentions, formatting and anchors when replacing selections across blocks. Use logical positions consistently for reading, copying, formatting, matching and rewriting content. Expose range slices and inline text runs to hosts. Decline unsupported block replacements over text without deleting the selection.

  Keep commit notifications and unaffected extension values working when a computed provider fails. Resolve presets once with the effective document profile. Honor host command and shortcut priorities, and restore editor clipboard settings when a renderer releases its overrides.

  Activate table cells once on Enter, F2 or double-click. Keep mark expansion consistent between keyboard input and headless commands. Simplify test fixtures, undo listeners and internal types.

  Typing over a selection deletes and then inserts, so suggest mode stages the new text before the struck text and input rules fire as they do at a caret. A container kept for its unselected children loses only the selected text, and deleting a range between two non-text blocks clears the selection. Loading an older document no longer emits a commit against the previous one, and search offsets stay correct after decomposed Hangul without `Intl.Segmenter`.

  Run AI inline undo and redo before document history. Keep follow-up replacements working after a turn is accepted, re-anchor follow-up rewrites on where the previous reply landed, keep a moved mention's pending suggestion from duplicating it on reject, and finish text-lane edits that could not land as errors.

  Keep regex anchors and lookarounds from matching at inline atoms. Drop pasted inline nodes the schema does not register instead of formatting the next character. Let host `pen.toggleMark` handlers claim mark shortcuts in table cells, let `toggleInlineMark` and `setInlineMark` run inside command handlers through core's new `toggleSelectionMark`, and close a controlled slash menu when a confirm finds its trigger gone.

  Breaking: no

- Updated dependencies [[`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0)]:
  - @input/pen-types@0.7.0
  - @input/pen-yjs@0.7.0
  - @input/pen-core@0.7.0
  - @input/pen-interop@0.7.0
  - @input/pen-schema@0.7.0

## 0.6.3

### Patch Changes

- Updated dependencies []:
  - @input/pen-core@0.6.3
  - @input/pen-yjs@0.6.3
  - @input/pen-interop@0.6.3
  - @input/pen-schema@0.6.3
  - @input/pen-types@0.6.3

## 0.6.2

### Patch Changes

- Updated dependencies [[`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53), [`3f4e1f6`](https://github.com/input-systems/pen/commit/3f4e1f6afbd4679029ded590aeea48a97be2c28d)]:
  - @input/pen-core@0.6.2
  - @input/pen-interop@0.6.2
  - @input/pen-schema@0.6.2
  - @input/pen-yjs@0.6.2
  - @input/pen-types@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [32ca84c]
- Updated dependencies [36d8242]
  - @input/pen-core@0.6.1
  - @input/pen-schema@0.6.1
  - @input/pen-yjs@0.6.1
  - @input/pen-interop@0.6.1
  - @input/pen-types@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
  - @input/pen-core@0.6.0
  - @input/pen-interop@0.6.0
  - @input/pen-types@0.6.0
  - @input/pen-schema@0.6.0
  - @input/pen-yjs@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies [54e74c6]
- Updated dependencies [307eb36]
  - @input/pen-types@0.5.2
  - @input/pen-core@0.5.2
  - @input/pen-yjs@0.5.2
  - @input/pen-interop@0.5.2
  - @input/pen-schema@0.5.2

## 0.5.1

### Patch Changes

- @input/pen-core@0.5.1
  - @input/pen-yjs@0.5.1
  - @input/pen-interop@0.5.1
  - @input/pen-schema@0.5.1
  - @input/pen-types@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [978f8c0]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
  - @input/pen-core@0.5.0
  - @input/pen-interop@0.5.0
  - @input/pen-yjs@0.5.0
  - @input/pen-schema@0.5.0
  - @input/pen-types@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [84f4d84]
- Updated dependencies [cc0b350]
- Updated dependencies [cc0b350]
  - @input/pen-core@0.4.0
  - @input/pen-types@0.4.0
  - @input/pen-interop@0.4.0
  - @input/pen-schema@0.4.0
  - @input/pen-yjs@0.4.0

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

- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [c921845]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
  - @input/pen-types@0.3.0
  - @input/pen-core@0.3.0
  - @input/pen-yjs@0.3.0
  - @input/pen-interop@0.3.0
  - @input/pen-schema@0.3.0

## 0.2.14

### Patch Changes

- Updated dependencies [b416b6d]
  - @input/pen-interop@0.2.14
  - @input/pen-core@0.2.14
  - @input/pen-yjs@0.2.14
  - @input/pen-schema@0.2.14
  - @input/pen-types@0.2.14

## 0.2.13

### Patch Changes

- Updated dependencies [8e2654b]
  - @input/pen-core@0.2.13
  - @input/pen-yjs@0.2.13
  - @input/pen-interop@0.2.13
  - @input/pen-schema@0.2.13
  - @input/pen-types@0.2.13

## 0.2.12

### Patch Changes

- Updated dependencies [859910e]
  - @input/pen-interop@0.2.12
  - @input/pen-schema@0.2.12
  - @input/pen-core@0.2.12
  - @input/pen-yjs@0.2.12
  - @input/pen-types@0.2.12

## 0.2.11

### Patch Changes

- @input/pen-core@0.2.11
  - @input/pen-yjs@0.2.11
  - @input/pen-interop@0.2.11
  - @input/pen-schema@0.2.11
  - @input/pen-types@0.2.11

## 0.2.10

### Patch Changes

- @input/pen-core@0.2.10
  - @input/pen-yjs@0.2.10
  - @input/pen-interop@0.2.10
  - @input/pen-schema@0.2.10
  - @input/pen-types@0.2.10

## 0.2.9

### Patch Changes

- @input/pen-core@0.2.9
  - @input/pen-yjs@0.2.9
  - @input/pen-interop@0.2.9
  - @input/pen-schema@0.2.9
  - @input/pen-types@0.2.9

## 0.2.8

### Patch Changes

- @input/pen-core@0.2.8
  - @input/pen-yjs@0.2.8
  - @input/pen-interop@0.2.8
  - @input/pen-schema@0.2.8
  - @input/pen-types@0.2.8

## 0.2.7

### Patch Changes

- @input/pen-core@0.2.7
  - @input/pen-yjs@0.2.7
  - @input/pen-interop@0.2.7
  - @input/pen-schema@0.2.7
  - @input/pen-types@0.2.7

## 0.2.6

### Patch Changes

- dcd1573: Republish the 0.2.4 train. Those tarballs shipped leftover 0.2.3 `dist/` (no rebuild before `pnpm release`), so `contentRole`, `getBlockContentRole`, and `getDocumentPlaceholderTargetBlockId` were in source and the changelog but not in the packages.
- Updated dependencies [dcd1573]
  - @input/pen-core@0.2.6
  - @input/pen-interop@0.2.6
  - @input/pen-schema@0.2.6
  - @input/pen-types@0.2.6
  - @input/pen-yjs@0.2.6

## 0.2.5

### Patch Changes

- @input/pen-core@0.2.5
  - @input/pen-yjs@0.2.5
  - @input/pen-interop@0.2.5
  - @input/pen-schema@0.2.5
  - @input/pen-types@0.2.5

## 0.2.4

### Patch Changes

- Updated dependencies [4ea7542]
  - @input/pen-types@0.2.4
  - @input/pen-core@0.2.4
  - @input/pen-yjs@0.2.4
  - @input/pen-interop@0.2.4
  - @input/pen-schema@0.2.4

## 0.2.3

### Patch Changes

- @input/pen-core@0.2.3
  - @input/pen-yjs@0.2.3
  - @input/pen-interop@0.2.3
  - @input/pen-schema@0.2.3
  - @input/pen-types@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [b359f9a]
  - @input/pen-core@0.2.2
  - @input/pen-yjs@0.2.2
  - @input/pen-interop@0.2.2
  - @input/pen-schema@0.2.2
  - @input/pen-types@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [ab64f16]
  - @input/pen-core@0.2.1
  - @input/pen-yjs@0.2.1
  - @input/pen-interop@0.2.1
  - @input/pen-schema@0.2.1
  - @input/pen-types@0.2.1

## 0.2.0

### Patch Changes

- Updated dependencies [e9a3129]
- Updated dependencies [e9a3129]
  - @input/pen-core@0.2.0
  - @input/pen-interop@0.2.0
  - @input/pen-schema@0.2.0
  - @input/pen-yjs@0.2.0
  - @input/pen-types@0.2.0

## 0.1.9

### Patch Changes

- Updated dependencies [7fb7864]
- Updated dependencies [7fb7864]
  - @input/pen-core@0.1.9
  - @input/pen-yjs@0.1.9
  - @input/pen-interop@0.1.9
  - @input/pen-schema@0.1.9
  - @input/pen-types@0.1.9

## 0.1.8

### Patch Changes

- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
  - @input/pen-core@0.1.8
  - @input/pen-interop@0.1.8
  - @input/pen-types@0.1.8
  - @input/pen-yjs@0.1.8
  - @input/pen-schema@0.1.8

## 0.1.7

### Patch Changes

- @input/pen-core@0.1.7
  - @input/pen-yjs@0.1.7
  - @input/pen-interop@0.1.7
  - @input/pen-schema@0.1.7
  - @input/pen-types@0.1.7

## 0.1.6

### Patch Changes

- Updated dependencies [d6a3b79]
- Updated dependencies [d6a3b79]
- Updated dependencies [d6a3b79]
  - @input/pen-interop@0.1.6
  - @input/pen-core@0.1.6
  - @input/pen-types@0.1.6
  - @input/pen-yjs@0.1.6
  - @input/pen-schema@0.1.6

## 0.1.5

### Patch Changes

- Updated dependencies [c926c5e]
- Updated dependencies [c926c5e]
- Updated dependencies [67bf230]
- Updated dependencies [c926c5e]
  - @input/pen-types@0.1.5
  - @input/pen-core@0.1.5
  - @input/pen-schema@0.1.5
  - @input/pen-yjs@0.1.5
  - @input/pen-interop@0.1.5

## 0.1.4

### Patch Changes

- @input/pen-core@0.1.4
  - @input/pen-yjs@0.1.4
  - @input/pen-interop@0.1.4
  - @input/pen-schema@0.1.4
  - @input/pen-types@0.1.4

## 0.1.3

### Patch Changes

- @input/pen-core@0.1.3
  - @input/pen-yjs@0.1.3
  - @input/pen-interop@0.1.3
  - @input/pen-schema@0.1.3
  - @input/pen-types@0.1.3

## 0.1.2

### Patch Changes

- 3f82c15: Updated playground hosting & docs
- Updated dependencies [e80fedc]
- Updated dependencies [e80fedc]
- Updated dependencies [3f82c15]
  - @input/pen-core@0.1.2
  - @input/pen-types@0.1.2
  - @input/pen-schema@0.1.2
  - @input/pen-interop@0.1.2
  - @input/pen-yjs@0.1.2

## 0.1.1

### Patch Changes

- d67b176: Fix AI generations losing their text when a collaborator types in the same block, and make a peer's AI run visible.

  Two separate faults met in the same block. `handleExternalCommit` cancels an active generation when a non-AI commit touches the block being written, which is right for the local user taking the keyboard back, but every update arriving through `applyUpdate` is `origin: "collaborator"` (COL1) and those were cancelling too. A peer typing anywhere in the block killed the run mid-stream and the model's remaining text never landed. The origins that leave a generation running are now a named set, and `collaborator` is in it.

  The `suggestion-splice` streaming sink then wrote each delta at the selection's original end offset plus the length streamed so far. Those offsets describe a document that stopped existing the moment a peer edited ahead of the write head: a two-character insert before the selection made every later delta land two characters early, splicing the arriving text into the middle of the text it was meant to follow. The sink now holds an anchor pair minted once at the start of the rewrite — a write head at the selection end and a delete start outside it — repairs both on content-move commits, and resolves them per delta, so a concurrent edit or a block split moves the head instead of corrupting it (ST2, AN14). Losing the rewritten text to a structural edit, or the block itself to a deletion, now reports a diagnostic instead of quietly appending.

  A peer's AI run is now visible as presence. The streaming preview is a local decoration and never enters the document (RS1), so there is nothing for a collaborator to sync; the run publishes a `streaming: { blockId }` awareness payload instead. That key was already being written but never arrived: the multiplayer validator dropped it as undeclared, and local presence writes replaced the awareness state wholesale, so any selection change unpublished it. `streaming` is now a declared, validated key, presence writes merge rather than replace, and `MultiplayerController.getRemoteStreaming()` plus a `pen-multiplayer-streaming` block decoration expose it to renderers. The run publishes the key once rather than on every flush, since the block id does not change and resending it would spend the peer's whole presence rate budget. COL2 is amended to name the declared key set — it claimed a `pen.*` namespace that no key has ever used.

  `createTwoPeerHarness` accepts `extensionsFor`, building each peer's extensions separately. An extension factory closes over the controller it activates, so two peers handed one instance share it, which made a headless two-peer test of any stateful extension impossible to write.

- Updated dependencies [2f9bbe2]
- Updated dependencies [f4220b9]
- Updated dependencies [d67b176]
- Updated dependencies [d67b176]
  - @input/pen-core@0.1.1
  - @input/pen-yjs@0.1.1
  - @input/pen-interop@0.1.1
  - @input/pen-schema@0.1.1
  - @input/pen-types@0.1.1

## 0.1.0

### Minor Changes

- a022804: First public release. Headless testing utilities and deterministic fixtures for Pen.

### Patch Changes

- e88ceeb: Remove leftover identity helpers, unused public aliases, and duplicated ingest-bound constants after the facet and empty-block migrations.
- Updated dependencies [e88ceeb]
- Updated dependencies [f4e78f9]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
  - @input/pen-core@0.1.0
  - @input/pen-types@0.1.0
  - @input/pen-yjs@0.1.0
  - @input/pen-interop@0.1.0
  - @input/pen-schema@0.1.0
