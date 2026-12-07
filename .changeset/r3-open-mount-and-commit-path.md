---
"@input/pen-core": patch
"@input/pen-yjs": patch
"@input/pen-dom": patch
---

Faster open of large documents.

- `resolveBlockDirection(editor, block, props?)` accepts the props the caller has just read from the block, and checks the bound document through `editor.documentScope.doc` instead of building `editor.internals` on every call (DIR1). The vanilla document tree passes the props it already read and reads each block's type once per update.
- The vanilla document tree builds its first sync detached and appends it to the root in one insertion, before any block is acked, so every ack still sees a connected element (P4).
- Normalization Rule 10: the delete that first builds the `parentId` index reads only what the build found, since the build has just read every stored block (SCALE2). Rule 4 reads each schema's prop defaults once instead of walking the prop schema per block; the parent-cycle walk allocates nothing for a block without a parent.
- Fewer allocations per op and per block on the commit path: the prototype-key walk uses a plain `Set`, a primitive payload value is checked without an ancestor set, a text delta becomes splices without intermediate arrays, a single splice is not sorted, root-level ids are ordered without a cycle guard, inline deltas are built without a spread, and the summary source keeps the fresh `toDelta` output of an arrived block instead of copying it.

Behaviour, stored documents, change summaries and events are unchanged.

Breaking: no — `resolveBlockDirection`'s new `props` parameter is optional. A hand-made `Editor` stand-in passed to it now needs `documentScope.doc`, which every real editor has.
