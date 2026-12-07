---
"@input/pen-ai": patch
"@input/pen-bench": patch
---

`deltaStreamExtension()` carries core's `textStreamExtension()` facet, because its streaming target writes through `editor.openTextStream` (ST10). It registers no second extension name, so installing `textStreamExtension()` beside it is safe. `@input/pen-ai/stream` re-exports `textStreamExtension()`. The `@input/pen-bench` SCALE4 soak installs `textStreamExtension()` on the editor it streams into.

Breaking: no
