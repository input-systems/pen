---
"@input/pen-dom": patch
---

The geometric pointer fallback (`pointToEditorSelectionPoint` for a coordinate no caret API resolves, such as a selection extended below the viewport) measures only the lines around the coordinate instead of every offset of the target block, and each character's range at most once. Line assignment is monotonic in logical offset, so a binary search finds the target line; every offset on the lines it scans is still scored, so bidi lines resolve as before. The returned offset is unchanged (G4, G3, SCALE6).

Breaking: no
