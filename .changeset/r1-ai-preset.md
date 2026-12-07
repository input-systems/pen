---
"@input/pen": minor
---

`defaultPreset()` no longer installs the document tools or the delta stream; the new `aiPreset()` adds them (and the opt-in smooth stream) ahead of the same editing stack. `@input/pen` imported those extensions statically, so `defaultPreset({ tools: false, deltaStream: false })` saved no bytes; a bundle that never references `aiPreset()` now drops `@input/pen-tools`, `@input/pen-ai/stream`, `@input/pen-ingest`, `@input/pen-markdown` and the Markdown parser (about 40 KB gzip of the default bundle). `tools: false` and `deltaStream: false` on `defaultPreset()` are deprecated no-ops.

Breaking: yes — a host that adds `aiExtension()` (or reads the document tool runtime or the delta stream) on top of `createEditor()` from `@input/pen` must pass `preset: aiPreset()`; without it `createEditor({ extensions: [aiExtension()] })` throws `Extension "ai" depends on "tools", which is not registered`.
