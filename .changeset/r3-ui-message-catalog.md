---
"@input/pen-types": minor
"@input/pen-core": minor
---

The English message defaults are split by who renders them (LOC1). `CORE_MESSAGE_CATALOG` (accessibility, selection, schema and editor chrome copy) is where `messagesFacet` starts. `UI_MESSAGE_CATALOG` (the `pen.ai.*`, `pen.search.*`, `pen.table.*`, `pen.slash.*`, `pen.suggestion.*`, `pen.toggle.*` and `pen.checklist.*` keys) is the fallback the React and Vue bindings and `@input/pen-ai` pass to the new `resolveEditorMessageWithFallback()`, so a vanilla bundle that renders none of that UI no longer carries those strings (about 1.5 KB gzip). Host and extension overrides through `messagesFacet` still win. `DEFAULT_MESSAGE_CATALOG` is still exported and still holds every key. New exports: `resolveUiMessage` from `@input/pen-dom` (what the bindings call), `CORE_MESSAGE_CATALOG`, `UI_MESSAGE_CATALOG`, `isCoreMessageKey`, `CoreMessageKey`, `UiMessageKey`, `resolveEditorMessageWithFallback`.

Breaking: yes — `editor.facet(messagesFacet)` no longer contains the UI keys' English defaults, and `resolveEditorMessage(editor, key)` for a UI key returns "" with a `message-missing` diagnostic unless a host or extension supplies the key; call `resolveEditorMessageWithFallback(editor, UI_MESSAGE_CATALOG, key)` or contribute `messagesFacet.of(UI_MESSAGE_CATALOG)` to keep them.
