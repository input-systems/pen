---
"@input/pen-core": patch
"@input/pen-dom": patch
---

Less memory after opening a large document: about 2 MB at 10,000 blocks in the marketing benchmark (SCALE4).

- `insert-block` no longer stores props equal to their schema default, which normalization deleted in the same transaction. When a later op in the same apply converts the block to another type, the skipped values are written back first, so a converted block keeps the value the insert named.
- The DIR1 direction cache keeps the 1,024 most recently used blocks instead of every block that was ever resolved.
- The change-summary block index and the normalize pass index keep no per-block copy of what they can read elsewhere (a listing count of 1, a set of stored ids).
- An import's change summary shares one frozen splice list among blocks whose inserted text has the same length.
- The block notifier shares one frozen props object, and one commit slice, among blocks of the same type whose props and last commit are equal. It drops the read context a mount builds at the end of that turn.

Breaking: no
