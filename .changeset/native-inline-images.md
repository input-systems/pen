---
"@input/pen-native": minor
"@input/pen-types": patch
"@input/pen-core": patch
"@input/pen-dom": patch
"@input/pen-react": patch
---

Share image placement and the AssetProvider contract across web and iOS. Use prepareImageInsertion for asynchronous imports and applyImageEdit for mapped ranges. A preview is local to the renderer. Pasting at the end leaves an editable paragraph after the image.

Display image blocks in iOS editors. Hosts can supply local previews and import photos from the picker or pasteboard. Users can select, move, remove and undo images.

Breaking: yes — Rebuild the native iOS view alongside the JavaScript upgrade. Hosts implementing PenEditorRef must implement pickImages and cancelImageImport.
