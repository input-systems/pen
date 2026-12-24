---
"@input/pen-native": minor
---

Display selectable inline labels on iOS, support rich copy, cut and paste, and expose headings, code, indentation, alignment and colors to host toolbars. Pasting over an image preserves formatting, and typing before the paste renders follows its caret.

Breaking: yes — Rebuild the iOS view with the updated JavaScript binding. Hosts implementing `PenEditorRef` must provide `setColor`, `setAlignment` and `indent`.
