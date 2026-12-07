---
"@input/pen-dom": patch
"@input/pen-react": patch
"@input/pen-vue": patch
"@input/pen-ai": patch
---

The React and Vue bindings and `@input/pen-ai` resolve their UI strings through `resolveUiMessage` / `resolveEditorMessageWithFallback()` with `UI_MESSAGE_CATALOG` as the fallback, so their English copy is unchanged when `messagesFacet` no longer carries it (LOC1). `@input/pen-dom` exports `resolveUiMessage`.

Breaking: no
