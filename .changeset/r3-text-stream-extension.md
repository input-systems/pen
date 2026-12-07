---
"@input/pen-core": minor
"@input/pen": minor
---

The streaming writer behind `editor.openTextStream` is now an extension (ST10). `textStreamExtension()` from `@input/pen-core` installs it. `aiPreset()` installs it, and `deltaStreamExtension()` carries it. `openTextStream` stays a method on `Editor`, so the AIB3 tool write guard still wraps it. A bundle that never references the extension drops the writer, its anchor repair, and the flush scheduler: about 1 KB gzip of an editing bundle.

An editor without the extension still has `editor.openTextStream`, but the call emits `diagnostic { code: "text-stream-unavailable", level: "warn" }` and returns a writer that drops every write. This affects `createEditor()` from `@input/pen-core`, and `@input/pen`'s `createEditor()` with `defaultPreset()`. Hosts that already use `aiPreset()` or `deltaStreamExtension()` do not need to change anything.

Breaking: yes — a host that calls `editor.openTextStream` without `aiPreset()` or `deltaStreamExtension()` must add `textStreamExtension()` to `extensions`.
