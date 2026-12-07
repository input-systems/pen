---
"@input/pen-core": patch
---

Cheaper hot paths for large documents. The before-apply op snapshot (OPB1) stores plain keys directly instead of one `defineProperty` per key (a key `Object.prototype` holds keeps the define), so an import of tens of thousands of ops copies about 3x faster. `BlockHandle.props` reads each schema's prop defaults once. The DIR1 direction cache keys an entry by the block's revision instead of a fingerprint holding a copy of the block's text (about 2.4 MB at 10,000 blocks), and clears when the editor binds another document, where a reused block id keeps its revision.

Breaking: no
