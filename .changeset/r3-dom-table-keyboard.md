---
"@input/pen-dom": minor
---

The table-cell keyboard and cell clipboard now ride with the surface that renders table cells (API9). `bindEditorDocumentKeyDown()` takes a new `cellSelectionKeyDown` option and routes a cell selection's keys only through it; `@input/pen-react` and `@input/pen-vue` pass `handleTableCellSelectionKeyDown`, so their behavior is unchanged. `mountEditor()` renders a table block without cells and no longer installs the grid keyboard, which takes about 2.1 KB gzip out of a vanilla bundle. `handleEditorDocumentKeyDown()` still includes the table-cell keyboard. New export: the `CellSelectionKeyDownHandler` type.

Breaking: yes — a host that calls `bindEditorDocumentKeyDown()` itself and draws its own table cells must pass `cellSelectionKeyDown: handleTableCellSelectionKeyDown` to keep arrow, Tab, Enter, copy, cut and paste keys on a cell selection. A `mountEditor()` host with a programmatic cell selection no longer gets those keys.
