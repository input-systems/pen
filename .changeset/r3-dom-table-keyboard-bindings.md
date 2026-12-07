---
"@input/pen-react": patch
"@input/pen-vue": patch
---

The React and Vue bindings pass `handleTableCellSelectionKeyDown` to `bindEditorDocumentKeyDown()` as `cellSelectionKeyDown`, so their table-cell keyboard and cell clipboard behave as before (API9).

Breaking: no
