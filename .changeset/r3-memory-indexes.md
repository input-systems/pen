---
"@input/pen-core": patch
---

Less memory per block after opening a large document (SCALE4). The change-summary block index keeps a `children` entry only for blocks that have children, `documentState`'s top-level list shares the root order's positions while no root is claimed by a `parentId` (it splits off on the first claim), a position list appended at its tail keeps no per-id replay mark, and the DIR1 direction cache stores one number per block instead of a record. No public API or behavior changes: `rootBlockIds()` may now return the same array as `blockOrder` while the two lists are equal, and both are still never mutated after being returned.

Breaking: no
