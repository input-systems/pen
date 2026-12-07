---
"@input/pen-core": patch
---

An apply that cannot place its pending chain of inserted root blocks in the block order now emits a `warn` diagnostic ("apply: could not place N inserted root block(s) in the block order") instead of throwing out of the apply (SCALE2).

Breaking: no
