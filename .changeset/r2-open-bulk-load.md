---
"@input/pen-core": patch
"@input/pen-types": patch
"@input/pen-dom": patch
"@input/pen-autoformat": patch
---

Faster bulk loads. An apply that inserts a chain of root blocks writes the chain as one `blockOrder` insert (SCALE2), and a splice into a block's empty text followed by ordered, non-overlapping `format-text` ranges is stored as attributed inserts instead of an insert the ranges then split (OPB2). The stored text, marks, order, change summaries, CRDT events, diagnostics, and undo steps are unchanged; the document stores fewer CRDT items, so its encoded state is smaller.

`onBeforeApply(hook, { skipOrigins })` names string origins a hook ignores: those applies neither call it nor copy their ops for it (OPB1). The autoformat hook declares its bypass origins this way, so an import or a peer's update no longer copies every op for it.

The vanilla document tree clones each block's host and, per block type, its inline content host from per-tree prototypes instead of building them attribute by attribute, so the browser shares their attribute storage and parsed RI1/RI5 inline styles (SCALE6).

Breaking: no
