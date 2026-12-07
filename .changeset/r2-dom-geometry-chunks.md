---
"@input/pen-dom": patch
---

Vertical caret motion and hit tests read only the chunks near their target in the vanilla `mountEditor` tree (G4, G5, SCALE6). ArrowUp/ArrowDown across a block boundary read every block's box to find the visual neighbour (about 5,000 `getBoundingClientRect` calls per Shift+ArrowDown at 10,000 blocks); it now reads the current chunk and the chunks either side (about 200), and `pointAt` reads the blocks of the chunks spanning the point. The answer is the same because chunks stack in flow. React and Vue render no chunks and keep the whole-root walk.

Breaking: no
