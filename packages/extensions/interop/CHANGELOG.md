# @input/pen-interop

## 0.7.0

### Patch Changes

- Updated dependencies [[`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0)]:
  - @input/pen-types@0.7.0
  - @input/pen-core@0.7.0
  - @input/pen-ingest@0.7.0
  - @input/pen-markdown@0.7.0

## 0.6.3

### Patch Changes

- Updated dependencies []:
  - @input/pen-core@0.6.3
  - @input/pen-ingest@0.6.3
  - @input/pen-markdown@0.6.3
  - @input/pen-types@0.6.3

## 0.6.2

### Patch Changes

- [#159](https://github.com/input-systems/pen/pull/159) [`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53) Thanks [@noudadrichem](https://github.com/noudadrichem)! - Keep nested quotes, paragraphs and fenced code inside their Markdown quotes and list items. Preserve hard breaks and literal footnote labels on import. Preserve ordered list start numbers and line breaks in HTML. Table column alignment now carries through Markdown and HTML and displays in React and Vue.

  Vue and vanilla avoid extra document reads when rendering list items without children.

  Breaking: no

- [#156](https://github.com/input-systems/pen/pull/156) [`3f4e1f6`](https://github.com/input-systems/pen/commit/3f4e1f6afbd4679029ded590aeea48a97be2c28d) Thanks [@MatteoGauthier](https://github.com/MatteoGauthier)! - Update HTML sanitization in Node.js to use `isomorphic-dompurify` 4.10 and jsdom 31. The supported Node.js versions stay the same.

  Breaking: no

- Updated dependencies [[`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53)]:
  - @input/pen-core@0.6.2
  - @input/pen-ingest@0.6.2
  - @input/pen-markdown@0.6.2
  - @input/pen-types@0.6.2

## 0.6.1

### Patch Changes

- Updated dependencies [32ca84c]
  - @input/pen-core@0.6.1
  - @input/pen-ingest@0.6.1
  - @input/pen-markdown@0.6.1
  - @input/pen-types@0.6.1

## 0.6.0

### Minor Changes

- 9355f96: Production builds ship less code (API7). The editing runtime packages publish a second ESM build under `dist/prod/`, exposed as a `production` condition in every `import` export, which webpack 5 in production mode and Vite builds resolve on their own (esbuild and Rollup when the condition is configured). It strips diagnostic prose and mangles package-private `_`-prefixed properties: about 5.3 KB gzip off an editor bundle. Module-level constants that an editor may never use (the review stylesheet, the AI egress and command facets, frozen vocabularies) are now annotated pure, so bundlers drop them when unused, and the editor-chrome stylesheet text no longer carries a CSS comment. The default artifact, which Node, tests, and dev servers load, keeps every diagnostic's prose.

  Breaking: yes — in a production bundle a `diagnostic` event's `message` is its `code` and `remediation` is omitted (CH5). Branch on `code`, or resolve the default condition if production diagnostics must carry prose.

### Patch Changes

- 9355f96: Browser builds parse pasted HTML with the browser's own `DOMParser` instead of `htmlparser2` (package-private `#html-parse` subpath import, `browser` condition); DOMPurify still sanitizes on every backend and headless builds keep `htmlparser2`. A browser bundle of `./html` no longer carries `htmlparser2`, `entities`, `domhandler`, `domutils` or `dom-serializer`. `exportPlainText` and the JSON exporter read top-level blocks and children from the document state's indexes, so exporting n blocks is linear instead of quadratic (10,000 blocks: about 36 s to 32 ms).

  Breaking: no

- 9355f96: Browser builds (the `browser` export condition) sanitize pasted and imported HTML without DOMPurify: `sanitizeHTML` walks an inert `DOMParser` document and enforces the same SEC3 allowlist, attribute hook, URI rules, `ATTR_VALUE_BREAKOUT` check and `FORBID_CONTENTS` set that DOMPurify enforces headless, so a browser bundle of `./html` no longer carries DOMPurify (about 12 KB gzip). Headless builds keep DOMPurify. The walk reads and moves nodes only through prototype accessors, so a `<form>` whose named controls shadow DOM properties (DOM clobbering) can neither hide children from it nor make it throw; clobbered forms are dropped with their content, as DOMPurify drops them, and a removed `is` attribute is left empty, as DOMPurify leaves it. The stylesheet pre-pass on every backend reads the untrusted document the same way, which fixes a `TypeError` that made HTML paste fail when a class rule matched a form with a control named `getAttribute` or `setAttribute`.

  In browser builds `sanitizeHTML` output can differ from DOMPurify's as text only: input without `<` is re-serialized rather than returned verbatim, and a text-only element whose escaped text looks like markup next to a comment keeps its text where DOMPurify removes the element. Imported blocks are identical.

  Breaking: no

- 9355f96: Security review fixes for the browser HTML sanitizer (SEC3).

  - The stylesheet pre-pass reads each CSS statement once. A pasted `<style>` of whitespace followed by semicolons was scanned quadratically, so about 1 MB of it froze the tab for over a minute; it is now linear. Both backends share this pre-pass.
  - The browser backend parses through a private Trusted Types policy named `pen-html`. On a page that enforces Trusted Types, HTML paste and import threw before; such a host now lists `pen-html` in its `trusted-types` CSP directive, as it listed `dompurify` before.

  Breaking: no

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
  - @input/pen-ingest@0.6.0
  - @input/pen-markdown@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies [54e74c6]
- Updated dependencies [307eb36]
  - @input/pen-types@0.5.2
  - @input/pen-core@0.5.2
  - @input/pen-ingest@0.5.2
  - @input/pen-markdown@0.5.2

## 0.5.1

### Patch Changes

- @input/pen-core@0.5.1
  - @input/pen-ingest@0.5.1
  - @input/pen-markdown@0.5.1
  - @input/pen-types@0.5.1

## 0.5.0

### Patch Changes

- b23ee9e: Editing and paste fixes (D7, D8, SEC3):

  - Typing `**bold**`, `*italic*`, `` `code` `` or another inline shortcut now ends that mark at the caret, so the text typed next is plain. Both the EditContext and contenteditable input paths run the inline rules in pen-dom.
  - Deleting the last characters of a link and retyping them puts the new characters back inside the link, up to as many characters as were deleted.
  - Enter on an empty last line of a code block leaves the block and opens a paragraph below.
  - Pasting HTML copied from a web page no longer turns the page's own background and text colour into highlight and colour marks; colours authored on the copied text itself are kept.

  Breaking: no

- Updated dependencies [978f8c0]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
- Updated dependencies [b23ee9e]
  - @input/pen-core@0.5.0
  - @input/pen-ingest@0.5.0
  - @input/pen-markdown@0.5.0
  - @input/pen-types@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [84f4d84]
- Updated dependencies [cc0b350]
- Updated dependencies [cc0b350]
  - @input/pen-core@0.4.0
  - @input/pen-types@0.4.0
  - @input/pen-ingest@0.4.0
  - @input/pen-markdown@0.4.0

## 0.3.0

### Minor Changes

- c921845: Raise `engines.node` from `>=22` to `^22.22.2 || ^24.15.0 || >=26.0.0` (HOST3). `@input/pen-interop` sanitizes HTML through `isomorphic-dompurify` 4.3, which builds its Node window with jsdom 30, and jsdom 30 declares that range; `@input/pen`, `@input/pen-react`, and `@input/pen-vue` depend on interop, so the workspace-wide floor moves with it. Node 22 releases before 22.22.2, Node 24 releases before 24.15.0, and Node 23 and 25 are no longer supported.

  Breaking: yes — hosts running Node below 22.22.2, 24.0–24.14, or 23/25 must move to a supported Node line (^22.22.2, ^24.15.0 or >=26.0.0)

### Patch Changes

- 56b8dfc: HTML import no longer drops pasted text.

  - Nested lists from Slack, Apple Notes and Google Docs keep every item at the right indent.
  - Block content wrapped in an inline element (Google Docs' outer `<b>`) stays as separate blocks.
  - Table captions and text outside `<code>` in a `<pre>` are kept.
  - A conversion that would still lose text falls back to plain paragraphs or the literal clipboard text.
  - The sanitizer's `isomorphic-dompurify` moves from `~2.36.0` to `~4.3.0`. Its allowlist and output are unchanged (SEC7).

  Breaking: no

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
  - @input/pen-ingest@0.3.0
  - @input/pen-markdown@0.3.0

## 0.2.14

### Patch Changes

- b416b6d: Import the inline content of a block container such as `<div>` as one paragraph, keeping its marks and `<br>` line breaks, instead of one paragraph per child with the breaks dropped. A container whose only content is a `<br>` (the Gmail and Apple Mail blank line, `<div><br></div>`) now imports as an empty paragraph, and source formatting whitespace between a container's inline children no longer becomes a line break. A `<br>` that ends any block's content, `<p>` included, no longer imports as a trailing newline, matching how browsers render it.
- @input/pen-core@0.2.14
  - @input/pen-ingest@0.2.14
  - @input/pen-markdown@0.2.14
  - @input/pen-types@0.2.14

## 0.2.13

### Patch Changes

- Updated dependencies [8e2654b]
  - @input/pen-core@0.2.13
  - @input/pen-ingest@0.2.13
  - @input/pen-markdown@0.2.13
  - @input/pen-types@0.2.13

## 0.2.12

### Patch Changes

- 859910e: Preserve HTML block structure, blank-line spacing, inline marks, lists, and text alignment when pasting formatted HTML.
- Updated dependencies [eeb5eb2]
  - @input/pen-ingest@0.2.12
  - @input/pen-core@0.2.12
  - @input/pen-markdown@0.2.12
  - @input/pen-types@0.2.12

## 0.2.11

### Patch Changes

- @input/pen-core@0.2.11
  - @input/pen-ingest@0.2.11
  - @input/pen-markdown@0.2.11
  - @input/pen-types@0.2.11

## 0.2.10

### Patch Changes

- @input/pen-core@0.2.10
  - @input/pen-ingest@0.2.10
  - @input/pen-markdown@0.2.10
  - @input/pen-types@0.2.10

## 0.2.9

### Patch Changes

- @input/pen-core@0.2.9
  - @input/pen-ingest@0.2.9
  - @input/pen-markdown@0.2.9
  - @input/pen-types@0.2.9

## 0.2.8

### Patch Changes

- @input/pen-core@0.2.8
  - @input/pen-ingest@0.2.8
  - @input/pen-markdown@0.2.8
  - @input/pen-types@0.2.8

## 0.2.7

### Patch Changes

- @input/pen-core@0.2.7
  - @input/pen-ingest@0.2.7
  - @input/pen-markdown@0.2.7
  - @input/pen-types@0.2.7

## 0.2.6

### Patch Changes

- dcd1573: Republish the 0.2.4 train. Those tarballs shipped leftover 0.2.3 `dist/` (no rebuild before `pnpm release`), so `contentRole`, `getBlockContentRole`, and `getDocumentPlaceholderTargetBlockId` were in source and the changelog but not in the packages.
- Updated dependencies [dcd1573]
  - @input/pen-core@0.2.6
  - @input/pen-ingest@0.2.6
  - @input/pen-markdown@0.2.6
  - @input/pen-types@0.2.6

## 0.2.5

### Patch Changes

- @input/pen-core@0.2.5
  - @input/pen-ingest@0.2.5
  - @input/pen-markdown@0.2.5
  - @input/pen-types@0.2.5

## 0.2.4

### Patch Changes

- Updated dependencies [4ea7542]
  - @input/pen-types@0.2.4
  - @input/pen-core@0.2.4
  - @input/pen-ingest@0.2.4
  - @input/pen-markdown@0.2.4

## 0.2.3

### Patch Changes

- @input/pen-core@0.2.3
  - @input/pen-ingest@0.2.3
  - @input/pen-markdown@0.2.3
  - @input/pen-types@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [b359f9a]
  - @input/pen-core@0.2.2
  - @input/pen-ingest@0.2.2
  - @input/pen-markdown@0.2.2
  - @input/pen-types@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [ab64f16]
  - @input/pen-core@0.2.1
  - @input/pen-ingest@0.2.1
  - @input/pen-markdown@0.2.1
  - @input/pen-types@0.2.1

## 0.2.0

### Patch Changes

- Updated dependencies [e9a3129]
- Updated dependencies [e9a3129]
  - @input/pen-core@0.2.0
  - @input/pen-ingest@0.2.0
  - @input/pen-markdown@0.2.0
  - @input/pen-types@0.2.0

## 0.1.9

### Patch Changes

- Updated dependencies [7fb7864]
- Updated dependencies [7fb7864]
  - @input/pen-core@0.1.9
  - @input/pen-ingest@0.1.9
  - @input/pen-markdown@0.1.9
  - @input/pen-types@0.1.9

## 0.1.8

### Patch Changes

- cb50239: Honor a block schema's `serialize.toHTML` for images (still admitting `src` through SEC1) and keep schema-emitted `<li>` attributes when wrapping list runs.
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
- Updated dependencies [cb50239]
  - @input/pen-core@0.1.8
  - @input/pen-types@0.1.8
  - @input/pen-ingest@0.1.8
  - @input/pen-markdown@0.1.8

## 0.1.7

### Patch Changes

- @input/pen-core@0.1.7
  - @input/pen-ingest@0.1.7
  - @input/pen-markdown@0.1.7
  - @input/pen-types@0.1.7

## 0.1.6

### Patch Changes

- d6a3b79: Admit validated `text-align` style keywords and the HTML `align` attribute through HTML sanitization so paste can preserve block alignment.
- Updated dependencies [d6a3b79]
- Updated dependencies [d6a3b79]
  - @input/pen-core@0.1.6
  - @input/pen-types@0.1.6
  - @input/pen-ingest@0.1.6
  - @input/pen-markdown@0.1.6

## 0.1.5

### Patch Changes

- Updated dependencies [c926c5e]
- Updated dependencies [c926c5e]
- Updated dependencies [67bf230]
- Updated dependencies [c926c5e]
  - @input/pen-types@0.1.5
  - @input/pen-core@0.1.5
  - @input/pen-ingest@0.1.5
  - @input/pen-markdown@0.1.5

## 0.1.4

### Patch Changes

- @input/pen-core@0.1.4
  - @input/pen-ingest@0.1.4
  - @input/pen-markdown@0.1.4
  - @input/pen-types@0.1.4

## 0.1.3

### Patch Changes

- @input/pen-core@0.1.3
  - @input/pen-ingest@0.1.3
  - @input/pen-markdown@0.1.3
  - @input/pen-types@0.1.3

## 0.1.2

### Patch Changes

- 3f82c15: Updated playground hosting & docs
- Updated dependencies [e80fedc]
- Updated dependencies [e80fedc]
- Updated dependencies [3f82c15]
  - @input/pen-core@0.1.2
  - @input/pen-types@0.1.2
  - @input/pen-ingest@0.1.2
  - @input/pen-markdown@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [2f9bbe2]
- Updated dependencies [d67b176]
- Updated dependencies [d67b176]
  - @input/pen-core@0.1.1
  - @input/pen-ingest@0.1.1
  - @input/pen-markdown@0.1.1
  - @input/pen-types@0.1.1

## 0.1.0

### Minor Changes

- a022804: First public release. Import and export for Pen with subpaths for HTML, Markdown, JSON, and XML.

### Patch Changes

- e88ceeb: Remove leftover identity helpers, unused public aliases, and duplicated ingest-bound constants after the facet and empty-block migrations.
- Updated dependencies [e88ceeb]
- Updated dependencies [f4e78f9]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
- Updated dependencies [a022804]
  - @input/pen-core@0.1.0
  - @input/pen-types@0.1.0
  - @input/pen-markdown@0.1.0
  - @input/pen-ingest@0.1.0
