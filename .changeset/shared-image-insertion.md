---
"@input/pen-types": patch
"@input/pen-core": patch
"@input/pen-dom": patch
"@input/pen-react": patch
---

Share image placement and the `AssetProvider` contract across web and iOS. Use `prepareImageInsertion` for asynchronous imports and `applyImageEdit` for mapped ranges. A preview stays local to the renderer. Pasting at the end leaves an editable paragraph after the image.

Breaking: no
