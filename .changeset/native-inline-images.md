---
"@input/pen-native": minor
---

Display images in the iPhone editor. Hosts can supply local previews and import photos from the picker or pasteboard. Users can select, move and remove photos, then undo the edit.

Breaking: yes — Rebuild the native iOS view alongside the JavaScript upgrade. Hosts implementing `PenEditorRef` must implement `pickImages` and `cancelImageImport`.
