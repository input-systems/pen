---
"@input/pen-core": patch
---

An apply that cannot place its pending chain of inserted root blocks in the block order now emits a `warn` diagnostic ("apply: could not place N inserted root block(s) in the block order") instead of throwing out of the apply (SCALE2). `insert-block` again writes every prop it is given, including values equal to the schema default, so converting a block to a type whose default differs keeps the value the insert named.

Breaking: no
