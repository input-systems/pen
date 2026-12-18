---
"@input/pen-dom": minor
---

Open large vanilla documents faster and use less memory at open. The default `mountEditor` stylesheet lets supported browsers defer layout of distant chunks. Every block stays mounted and receives edits. Memory can grow as the browser lays out more of the document.

Breaking: yes — the initial scroll height is an estimate and interior chunks can clip or restack host UI. Hosts that need eager layout or draw across chunk boundaries can restore the previous behavior with `[data-pen-block-chunk] { content-visibility: visible; }`.
