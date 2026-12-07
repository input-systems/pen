---
"@input/pen-core": patch
---

Less memory after opening a large document. The retained `lastChangeSummary` shares one frozen empty `formatRanges` and copies splice lists to their length, and the per-commit stored-block reader is released after the commit is dispatched (SCALE4).

Breaking: no
