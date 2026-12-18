# @input/pen

## 0.7.0

### Patch Changes

- Updated dependencies [[`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0)]:
  - @input/pen-types@0.7.0
  - @input/pen-core@0.7.0
  - @input/pen-shortcuts@0.7.0
  - @input/pen-tools@0.7.0
  - @input/pen-ai@0.7.0
  - @input/pen-undo@0.7.0
  - @input/pen-interop@0.7.0
  - @input/pen-schema@0.7.0

## 0.6.3

### Patch Changes

- Updated dependencies []:
  - @input/pen-core@0.6.3
  - @input/pen-ai@0.6.3
  - @input/pen-interop@0.6.3
  - @input/pen-shortcuts@0.6.3
  - @input/pen-tools@0.6.3
  - @input/pen-undo@0.6.3
  - @input/pen-schema@0.6.3
  - @input/pen-types@0.6.3

## 0.6.2

### Patch Changes

- Updated dependencies [[`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53), [`3f4e1f6`](https://github.com/input-systems/pen/commit/3f4e1f6afbd4679029ded590aeea48a97be2c28d)]:
  - @input/pen-core@0.6.2
  - @input/pen-interop@0.6.2
  - @input/pen-schema@0.6.2
  - @input/pen-shortcuts@0.6.2
  - @input/pen-tools@0.6.2
  - @input/pen-undo@0.6.2
  - @input/pen-ai@0.6.2
  - @input/pen-types@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [32ca84c]
- Updated dependencies [36d8242]
  - @input/pen-core@0.6.1
  - @input/pen-schema@0.6.1
  - @input/pen-shortcuts@0.6.1
  - @input/pen-tools@0.6.1
  - @input/pen-undo@0.6.1
  - @input/pen-ai@0.6.1
  - @input/pen-interop@0.6.1
  - @input/pen-types@0.6.1

## 0.6.0

### Minor Changes

- 9355f96: `defaultPreset()` no longer installs the document tools or the delta stream; the new `aiPreset()` adds them (and the opt-in smooth stream) ahead of the same editing stack. `@input/pen` imported those extensions statically, so `defaultPreset({ tools: false, deltaStream: false })` saved no bytes; a bundle that never references `aiPreset()` now drops `@input/pen-tools`, `@input/pen-ai/stream`, `@input/pen-ingest`, `@input/pen-markdown` and the Markdown parser (about 40 KB gzip of the default bundle). `tools: false` and `deltaStream: false` on `defaultPreset()` are deprecated no-ops.

  Breaking: yes — a host that adds `aiExtension()` (or reads the document tool runtime or the delta stream) on top of `createEditor()` from `@input/pen` must pass `preset: aiPreset()`; without it `createEditor({ extensions: [aiExtension()] })` throws `Extension "ai" depends on "tools", which is not registered`.

- 9355f96: Production builds ship less code (API7). The editing runtime packages publish a second ESM build under `dist/prod/`, exposed as a `production` condition in every `import` export, which webpack 5 in production mode and Vite builds resolve on their own (esbuild and Rollup when the condition is configured). It strips diagnostic prose and mangles package-private `_`-prefixed properties: about 5.3 KB gzip off an editor bundle. Module-level constants that an editor may never use (the review stylesheet, the AI egress and command facets, frozen vocabularies) are now annotated pure, so bundlers drop them when unused, and the editor-chrome stylesheet text no longer carries a CSS comment. The default artifact, which Node, tests, and dev servers load, keeps every diagnostic's prose.

  Breaking: yes — in a production bundle a `diagnostic` event's `message` is its `code` and `remediation` is omitted (CH5). Branch on `code`, or resolve the default condition if production diagnostics must carry prose.

- 9355f96: The streaming writer behind `editor.openTextStream` is now an extension (ST10). `textStreamExtension()` from `@input/pen-core` installs it. `aiPreset()` installs it, and `deltaStreamExtension()` carries it. `openTextStream` stays a method on `Editor`, so the AIB3 tool write guard still wraps it. A bundle that never references the extension drops the writer, its anchor repair, and the flush scheduler: about 1 KB gzip of an editing bundle.

  An editor without the extension still has `editor.openTextStream`, but the call emits `diagnostic { code: "text-stream-unavailable", level: "warn" }` and returns a writer that drops every write. This affects `createEditor()` from `@input/pen-core`, and `@input/pen`'s `createEditor()` with `defaultPreset()`. Hosts that already use `aiPreset()` or `deltaStreamExtension()` do not need to change anything.

  Breaking: yes — a host that calls `editor.openTextStream` without `aiPreset()` or `deltaStreamExtension()` must add `textStreamExtension()` to `extensions`.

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
- Updated dependencies [9355f96]
- Updated dependencies [9355f96]
  - @input/pen-core@0.6.0
  - @input/pen-interop@0.6.0
  - @input/pen-types@0.6.0
  - @input/pen-schema@0.6.0
  - @input/pen-shortcuts@0.6.0
  - @input/pen-undo@0.6.0
  - @input/pen-ai@0.6.0
  - @input/pen-tools@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies [54e74c6]
- Updated dependencies [307eb36]
  - @input/pen-types@0.5.2
  - @input/pen-core@0.5.2
  - @input/pen-ai@0.5.2
  - @input/pen-interop@0.5.2
  - @input/pen-shortcuts@0.5.2
  - @input/pen-tools@0.5.2
  - @input/pen-undo@0.5.2
  - @input/pen-schema@0.5.2

## 0.5.1

### Patch Changes

- @input/pen-core@0.5.1
  - @input/pen-ai@0.5.1
  - @input/pen-interop@0.5.1
  - @input/pen-shortcuts@0.5.1
  - @input/pen-tools@0.5.1
  - @input/pen-undo@0.5.1
  - @input/pen-schema@0.5.1
  - @input/pen-types@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [978f8c0]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
  - @input/pen-core@0.5.0
  - @input/pen-interop@0.5.0
  - @input/pen-undo@0.5.0
  - @input/pen-ai@0.5.0
  - @input/pen-shortcuts@0.5.0
  - @input/pen-tools@0.5.0
  - @input/pen-schema@0.5.0
  - @input/pen-types@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [84f4d84]
- Updated dependencies [cc0b350]
- Updated dependencies [cc0b350]
  - @input/pen-core@0.4.0
  - @input/pen-types@0.4.0
  - @input/pen-ai@0.4.0
  - @input/pen-interop@0.4.0
  - @input/pen-shortcuts@0.4.0
  - @input/pen-tools@0.4.0
  - @input/pen-undo@0.4.0
  - @input/pen-schema@0.4.0

## 0.3.0

### Minor Changes

- c921845: Raise `engines.node` from `>=22` to `^22.22.2 || ^24.15.0 || >=26.0.0` (HOST3). `@input/pen-interop` sanitizes HTML through `isomorphic-dompurify` 4.3, which builds its Node window with jsdom 30, and jsdom 30 declares that range; `@input/pen`, `@input/pen-react`, and `@input/pen-vue` depend on interop, so the workspace-wide floor moves with it. Node 22 releases before 22.22.2, Node 24 releases before 24.15.0, and Node 23 and 25 are no longer supported.

  Breaking: yes — hosts running Node below 22.22.2, 24.0–24.14, or 23/25 must move to a supported Node line (^22.22.2, ^24.15.0 or >=26.0.0)

### Patch Changes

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
  - @input/pen-tools@0.3.0
  - @input/pen-ai@0.3.0
  - @input/pen-core@0.3.0
  - @input/pen-undo@0.3.0
  - @input/pen-interop@0.3.0
  - @input/pen-schema@0.3.0
  - @input/pen-shortcuts@0.3.0

## 0.2.14

### Patch Changes

- Updated dependencies [b416b6d]
  - @input/pen-interop@0.2.14
  - @input/pen-core@0.2.14
  - @input/pen-ai@0.2.14
  - @input/pen-shortcuts@0.2.14
  - @input/pen-tools@0.2.14
  - @input/pen-undo@0.2.14
  - @input/pen-schema@0.2.14
  - @input/pen-types@0.2.14

## 0.2.13

### Patch Changes

- Updated dependencies [8e2654b]
  - @input/pen-core@0.2.13
  - @input/pen-ai@0.2.13
  - @input/pen-interop@0.2.13
  - @input/pen-shortcuts@0.2.13
  - @input/pen-tools@0.2.13
  - @input/pen-undo@0.2.13
  - @input/pen-schema@0.2.13
  - @input/pen-types@0.2.13

## 0.2.12

### Patch Changes

- Updated dependencies [eeb5eb2]
- Updated dependencies [859910e]
  - @input/pen-ai@0.2.12
  - @input/pen-tools@0.2.12
  - @input/pen-interop@0.2.12
  - @input/pen-schema@0.2.12
  - @input/pen-shortcuts@0.2.12
  - @input/pen-undo@0.2.12
  - @input/pen-core@0.2.12
  - @input/pen-types@0.2.12

## 0.2.11

### Patch Changes

- @input/pen-core@0.2.11
  - @input/pen-ai@0.2.11
  - @input/pen-interop@0.2.11
  - @input/pen-shortcuts@0.2.11
  - @input/pen-tools@0.2.11
  - @input/pen-undo@0.2.11
  - @input/pen-schema@0.2.11
  - @input/pen-types@0.2.11

## 0.2.10

### Patch Changes

- Updated dependencies [cbe4112]
  - @input/pen-ai@0.2.10
  - @input/pen-core@0.2.10
  - @input/pen-interop@0.2.10
  - @input/pen-shortcuts@0.2.10
  - @input/pen-tools@0.2.10
  - @input/pen-undo@0.2.10
  - @input/pen-schema@0.2.10
  - @input/pen-types@0.2.10

## 0.2.9

### Patch Changes

- Updated dependencies [8c4116f]
  - @input/pen-ai@0.2.9
  - @input/pen-core@0.2.9
  - @input/pen-interop@0.2.9
  - @input/pen-shortcuts@0.2.9
  - @input/pen-tools@0.2.9
  - @input/pen-undo@0.2.9
  - @input/pen-schema@0.2.9
  - @input/pen-types@0.2.9

## 0.2.8

### Patch Changes

- Updated dependencies [9b0dcd2]
  - @input/pen-ai@0.2.8
  - @input/pen-core@0.2.8
  - @input/pen-interop@0.2.8
  - @input/pen-shortcuts@0.2.8
  - @input/pen-tools@0.2.8
  - @input/pen-undo@0.2.8
  - @input/pen-schema@0.2.8
  - @input/pen-types@0.2.8

## 0.2.7

### Patch Changes

- Updated dependencies [d12e779]
  - @input/pen-ai@0.2.7
  - @input/pen-core@0.2.7
  - @input/pen-interop@0.2.7
  - @input/pen-shortcuts@0.2.7
  - @input/pen-tools@0.2.7
  - @input/pen-undo@0.2.7
  - @input/pen-schema@0.2.7
  - @input/pen-types@0.2.7

## 0.2.6

### Patch Changes

- dcd1573: Republish the 0.2.4 train. Those tarballs shipped leftover 0.2.3 `dist/` (no rebuild before `pnpm release`), so `contentRole`, `getBlockContentRole`, and `getDocumentPlaceholderTargetBlockId` were in source and the changelog but not in the packages.
- Updated dependencies [dcd1573]
  - @input/pen-ai@0.2.6
  - @input/pen-core@0.2.6
  - @input/pen-interop@0.2.6
  - @input/pen-schema@0.2.6
  - @input/pen-shortcuts@0.2.6
  - @input/pen-tools@0.2.6
  - @input/pen-types@0.2.6
  - @input/pen-undo@0.2.6

## 0.2.5

### Patch Changes

- @input/pen-core@0.2.5
  - @input/pen-ai@0.2.5
  - @input/pen-interop@0.2.5
  - @input/pen-shortcuts@0.2.5
  - @input/pen-tools@0.2.5
  - @input/pen-undo@0.2.5
  - @input/pen-schema@0.2.5
  - @input/pen-types@0.2.5

## 0.2.4

### Patch Changes

- Updated dependencies [4ea7542]
  - @input/pen-types@0.2.4
  - @input/pen-core@0.2.4
  - @input/pen-ai@0.2.4
  - @input/pen-interop@0.2.4
  - @input/pen-shortcuts@0.2.4
  - @input/pen-tools@0.2.4
  - @input/pen-undo@0.2.4
  - @input/pen-schema@0.2.4

## 0.2.3

### Patch Changes

- @input/pen-core@0.2.3
  - @input/pen-ai@0.2.3
  - @input/pen-interop@0.2.3
  - @input/pen-shortcuts@0.2.3
  - @input/pen-tools@0.2.3
  - @input/pen-undo@0.2.3
  - @input/pen-schema@0.2.3
  - @input/pen-types@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [b359f9a]
  - @input/pen-core@0.2.2
  - @input/pen-ai@0.2.2
  - @input/pen-interop@0.2.2
  - @input/pen-shortcuts@0.2.2
  - @input/pen-tools@0.2.2
  - @input/pen-undo@0.2.2
  - @input/pen-schema@0.2.2
  - @input/pen-types@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [879773c]
- Updated dependencies [ab64f16]
  - @input/pen-ai@0.2.1
  - @input/pen-core@0.2.1
  - @input/pen-interop@0.2.1
  - @input/pen-shortcuts@0.2.1
  - @input/pen-tools@0.2.1
  - @input/pen-undo@0.2.1
  - @input/pen-schema@0.2.1
  - @input/pen-types@0.2.1

## 0.2.0

### Patch Changes

- Updated dependencies [e9a3129]
- Updated dependencies [e9a3129]
- Updated dependencies [e9a3129]
- Updated dependencies [e9a3129]
  - @input/pen-core@0.2.0
  - @input/pen-ai@0.2.0
  - @input/pen-interop@0.2.0
  - @input/pen-shortcuts@0.2.0
  - @input/pen-tools@0.2.0
  - @input/pen-undo@0.2.0
  - @input/pen-schema@0.2.0
  - @input/pen-types@0.2.0

## 0.1.9

### Patch Changes

- 7fb7864: Add a smooth-stream extension that paces paint of streamed text while the document stays complete.
- Updated dependencies [7fb7864]
- Updated dependencies [7fb7864]
  - @input/pen-core@0.1.9
  - @input/pen-ai@0.1.9
  - @input/pen-interop@0.1.9
  - @input/pen-shortcuts@0.1.9
  - @input/pen-tools@0.1.9
  - @input/pen-undo@0.1.9
  - @input/pen-schema@0.1.9
  - @input/pen-types@0.1.9

## 0.1.8

### Patch Changes

- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
  - @input/pen-core@0.1.8
  - @input/pen-ai@0.1.8
  - @input/pen-tools@0.1.8
  - @input/pen-interop@0.1.8
  - @input/pen-types@0.1.8
  - @input/pen-shortcuts@0.1.8
  - @input/pen-undo@0.1.8
  - @input/pen-schema@0.1.8

## 0.1.7

### Patch Changes

- @input/pen-core@0.1.7
  - @input/pen-ai@0.1.7
  - @input/pen-interop@0.1.7
  - @input/pen-shortcuts@0.1.7
  - @input/pen-tools@0.1.7
  - @input/pen-undo@0.1.7
  - @input/pen-schema@0.1.7
  - @input/pen-types@0.1.7

## 0.1.6

### Patch Changes

- d6a3b79: Cut and image drop close the undo capture window the same way paste already does. `clipboardFacet` now merges paste-importer tables (last-wins per key) so multiple providers compose, and the starter HTML clipboard contributes through that facet instead of `assignSlot`.
- Updated dependencies [d6a3b79]
- Updated dependencies [d6a3b79]
- Updated dependencies [d6a3b79]
  - @input/pen-interop@0.1.6
  - @input/pen-core@0.1.6
  - @input/pen-ai@0.1.6
  - @input/pen-types@0.1.6
  - @input/pen-shortcuts@0.1.6
  - @input/pen-tools@0.1.6
  - @input/pen-undo@0.1.6
  - @input/pen-schema@0.1.6

## 0.1.5

### Patch Changes

- Updated dependencies [c926c5e]
- Updated dependencies [c926c5e]
- Updated dependencies [67bf230]
- Updated dependencies [67bf230]
- Updated dependencies [c926c5e]
  - @input/pen-types@0.1.5
  - @input/pen-core@0.1.5
  - @input/pen-schema@0.1.5
  - @input/pen-ai@0.1.5
  - @input/pen-shortcuts@0.1.5
  - @input/pen-tools@0.1.5
  - @input/pen-undo@0.1.5
  - @input/pen-interop@0.1.5

## 0.1.4

### Patch Changes

- @input/pen-core@0.1.4
  - @input/pen-ai@0.1.4
  - @input/pen-interop@0.1.4
  - @input/pen-shortcuts@0.1.4
  - @input/pen-tools@0.1.4
  - @input/pen-undo@0.1.4
  - @input/pen-schema@0.1.4
  - @input/pen-types@0.1.4

## 0.1.3

### Patch Changes

- @input/pen-core@0.1.3
  - @input/pen-ai@0.1.3
  - @input/pen-interop@0.1.3
  - @input/pen-shortcuts@0.1.3
  - @input/pen-tools@0.1.3
  - @input/pen-undo@0.1.3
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
  - @input/pen-ai@0.1.2
  - @input/pen-interop@0.1.2
  - @input/pen-shortcuts@0.1.2
  - @input/pen-tools@0.1.2
  - @input/pen-undo@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [2f9bbe2]
- Updated dependencies [d67b176]
- Updated dependencies [d67b176]
- Updated dependencies [d67b176]
  - @input/pen-core@0.1.1
  - @input/pen-ai@0.1.1
  - @input/pen-undo@0.1.1
  - @input/pen-tools@0.1.1
  - @input/pen-interop@0.1.1
  - @input/pen-shortcuts@0.1.1
  - @input/pen-schema@0.1.1
  - @input/pen-types@0.1.1

## 0.1.0

### Minor Changes

- 78d0efd: First public release. The batteries-included starter for Pen. `createEditor` and `createHeadlessEditor` default an omitted `preset` to `defaultPreset()`, which assembles the default schema, document tools, delta stream, undo, rich-text shortcuts, and HTML clipboard, so the quickstart is one import and a bare `createEditor()`. Explicit `preset`, `schema`, and `extensions` pass through unchanged; `@input/pen-core` remains the bare, preset-free constructor.

### Patch Changes

- Updated dependencies [e88ceeb]
- Updated dependencies [f4e78f9]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
  - @input/pen-core@0.1.0
  - @input/pen-types@0.1.0
  - @input/pen-ai@0.1.0
  - @input/pen-interop@0.1.0
  - @input/pen-tools@0.1.0
  - @input/pen-undo@0.1.0
  - @input/pen-shortcuts@0.1.0
  - @input/pen-schema@0.1.0
