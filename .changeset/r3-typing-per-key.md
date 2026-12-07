---
"@input/pen-core": patch
"@input/pen-undo": patch
"@input/pen-dom": patch
---

Less work per typed character. A collapsed caret holds one selection anchor for both endpoints instead of minting, repairing and resolving the same relative position twice (AS1). First-strong direction resolution classifies ASCII without the Unicode letter regex (DIR1). The undo manager keeps one idle timer per typing burst and moves its deadline instead of clearing and re-arming a timer on every commit; groups still close `groupTimeout` after the last tracked commit. The hidden focus sink skips attribute writes when it is already hidden (AX1).

Breaking: no
