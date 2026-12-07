---
"@input/pen-core": patch
"@input/pen-dom": patch
---

Review fixes for the large-document changes in this release.

- SCALE2: a root `insert-block` that starts a new run now has the previous run written first, inside the apply's own guard. A failed write is reported as the run's diagnostic, never as the new insert's, and the new block is still placed.
- Rule 4: a block id deleted and inserted again in one apply no longer inherits the first insert's skipped default props when a later op converts it.
- SCALE6: a vanilla `mountEditor` tree over a host's own `BlockNotifier` (one without `unsubscribeBlock`) subscribes each block with its own callback, so a notifier that calls `onChange()` without the block id still re-renders the block.
- SCALE6: hit tests and vertical motion read only the editor root's own chunk wrappers, never those of a vanilla editor nested inside one of its blocks.

Breaking: no
