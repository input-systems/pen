# @input/pen-markdown

## 0.7.0

### Patch Changes

- Updated dependencies [[`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0)]:
  - @input/pen-types@0.7.0
  - @input/pen-core@0.7.0

## 0.6.3

### Patch Changes

- Updated dependencies []:
  - @input/pen-core@0.6.3
  - @input/pen-types@0.6.3

## 0.6.2

### Patch Changes

- [#159](https://github.com/input-systems/pen/pull/159) [`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53) Thanks [@noudadrichem](https://github.com/noudadrichem)! - Keep nested quotes, paragraphs and fenced code inside their Markdown quotes and list items. Preserve hard breaks and literal footnote labels on import. Preserve ordered list start numbers and line breaks in HTML. Table column alignment now carries through Markdown and HTML and displays in React and Vue.

  Vue and vanilla avoid extra document reads when rendering list items without children.

  Breaking: no

- Updated dependencies [[`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53)]:
  - @input/pen-core@0.6.2
  - @input/pen-types@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [32ca84c]
  - @input/pen-core@0.6.1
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
  - @input/pen-core@0.6.0
  - @input/pen-types@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies [54e74c6]
- Updated dependencies [307eb36]
  - @input/pen-types@0.5.2
  - @input/pen-core@0.5.2

## 0.5.1

### Patch Changes

- @input/pen-core@0.5.1
  - @input/pen-types@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [978f8c0]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
  - @input/pen-core@0.5.0
  - @input/pen-types@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [84f4d84]
- Updated dependencies [cc0b350]
- Updated dependencies [cc0b350]
  - @input/pen-core@0.4.0
  - @input/pen-types@0.4.0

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
- Updated dependencies [c921845]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
- Updated dependencies [56b8dfc]
  - @input/pen-types@0.3.0
  - @input/pen-core@0.3.0

## 0.2.14

### Patch Changes

- @input/pen-core@0.2.14
  - @input/pen-types@0.2.14

## 0.2.13

### Patch Changes

- Updated dependencies [8e2654b]
  - @input/pen-core@0.2.13
  - @input/pen-types@0.2.13

## 0.2.12

### Patch Changes

- @input/pen-core@0.2.12
  - @input/pen-types@0.2.12

## 0.2.11

### Patch Changes

- @input/pen-core@0.2.11
  - @input/pen-types@0.2.11

## 0.2.10

### Patch Changes

- @input/pen-core@0.2.10
  - @input/pen-types@0.2.10

## 0.2.9

### Patch Changes

- @input/pen-core@0.2.9
  - @input/pen-types@0.2.9

## 0.2.8

### Patch Changes

- @input/pen-core@0.2.8
  - @input/pen-types@0.2.8

## 0.2.7

### Patch Changes

- @input/pen-core@0.2.7
  - @input/pen-types@0.2.7

## 0.2.6

### Patch Changes

- dcd1573: Republish the 0.2.4 train. Those tarballs shipped leftover 0.2.3 `dist/` (no rebuild before `pnpm release`), so `contentRole`, `getBlockContentRole`, and `getDocumentPlaceholderTargetBlockId` were in source and the changelog but not in the packages.
- Updated dependencies [dcd1573]
  - @input/pen-core@0.2.6
  - @input/pen-types@0.2.6

## 0.2.5

### Patch Changes

- @input/pen-core@0.2.5
  - @input/pen-types@0.2.5

## 0.2.4

### Patch Changes

- Updated dependencies [4ea7542]
  - @input/pen-types@0.2.4
  - @input/pen-core@0.2.4

## 0.2.3

### Patch Changes

- @input/pen-core@0.2.3
  - @input/pen-types@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [b359f9a]
  - @input/pen-core@0.2.2
  - @input/pen-types@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [ab64f16]
  - @input/pen-core@0.2.1
  - @input/pen-types@0.2.1

## 0.2.0

### Patch Changes

- Updated dependencies [e9a3129]
- Updated dependencies [e9a3129]
  - @input/pen-core@0.2.0
  - @input/pen-types@0.2.0

## 0.1.9

### Patch Changes

- Updated dependencies [7fb7864]
- Updated dependencies [7fb7864]
  - @input/pen-core@0.1.9
  - @input/pen-types@0.1.9

## 0.1.8

### Patch Changes

- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
  - @input/pen-core@0.1.8
  - @input/pen-types@0.1.8

## 0.1.7

### Patch Changes

- @input/pen-core@0.1.7
  - @input/pen-types@0.1.7

## 0.1.6

### Patch Changes

- Updated dependencies [d6a3b79]
- Updated dependencies [d6a3b79]
  - @input/pen-core@0.1.6
  - @input/pen-types@0.1.6

## 0.1.5

### Patch Changes

- Updated dependencies [c926c5e]
- Updated dependencies [c926c5e]
- Updated dependencies [67bf230]
- Updated dependencies [c926c5e]
  - @input/pen-types@0.1.5
  - @input/pen-core@0.1.5

## 0.1.4

### Patch Changes

- @input/pen-core@0.1.4
  - @input/pen-types@0.1.4

## 0.1.3

### Patch Changes

- @input/pen-core@0.1.3
  - @input/pen-types@0.1.3

## 0.1.2

### Patch Changes

- 3f82c15: Updated playground hosting & docs
- Updated dependencies [e80fedc]
- Updated dependencies [e80fedc]
- Updated dependencies [3f82c15]
  - @input/pen-core@0.1.2
  - @input/pen-types@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [2f9bbe2]
- Updated dependencies [d67b176]
- Updated dependencies [d67b176]
  - @input/pen-core@0.1.1
  - @input/pen-types@0.1.1

## 0.1.0

### Minor Changes

- a022804: First public release. Shared markdown serialization helpers for Pen.

### Patch Changes

- e88ceeb: Remove leftover identity helpers, unused public aliases, and duplicated ingest-bound constants after the facet and empty-block migrations.
- Updated dependencies [e88ceeb]
- Updated dependencies [f4e78f9]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
  - @input/pen-core@0.1.0
  - @input/pen-types@0.1.0
