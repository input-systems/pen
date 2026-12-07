---
"@input/pen-dom": patch
---

Typing edits the field's text nodes in place instead of adding one per character, keeps unmarked text out of an adjacent mark element, and writes the native caret once per typed character on the EditContext path (S1, FE9, SCALE6). Selection read-back, offset mapping and keymap matching do less work per key.

Breaking: no
