---
"@input/pen-core": patch
---

A commit event's `selectionBefore` / `selectionAfter` now keep a cell selection's in-cell text range (`text`). The snapshot that copies the selection record into the event dropped it, so a listener saw a cell selection without the caret range the editor held (OB6).

Breaking: no
