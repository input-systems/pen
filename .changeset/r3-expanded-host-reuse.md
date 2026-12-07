---
"@input/pen-dom": patch
---

A cross-block selection that grows or shrinks keeps its expanded editing host instead of releasing and re-attaching it at every block crossed, and the editor-chrome sheet gives the blocks host the line breaking an editing host gets (`overflow-wrap: break-word`, `-webkit-line-break: after-white-space`). The closest-block fallback behind pointer and vertical-motion hit tests reads only the chunks near the point on a chunked root, as `pointAt`'s nearest-edge search already did. Extending a selection across a large document no longer restyles and relays out the whole document per block, nor measures every block once the range passes the viewport, and text no longer rewraps when it becomes editable (SCALE6, S1, HOST6, G4).

Breaking: no
