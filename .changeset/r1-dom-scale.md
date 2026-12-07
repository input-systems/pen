---
"@input/pen-dom": minor
---

Large documents type and open faster in the vanilla `mountEditor` tree (SCALE6). The root list renders inside `div[data-pen-block-chunk]` wrappers of at most 128 top-level elements, each its own paint layer, so a keystroke lays out and repaints one chunk instead of the whole document. Mounting is linear (placing N blocks re-walked the live `children` collection after every insert), the caret-boundary ancestor walk stops at the inline content host, the block element lookup is cached per root, block props are read once per render, and a first render appends the reconciled fragment in one insertion.

A text block's inline content host is now the block's only type host: `div[data-pen-editor-block] > span[data-pen-inline-content][data-block-type]`, without the `div[data-block-type]` that wrapped it. The RI1/RI5 inline styles are written as the `style` attribute at creation and `text-align` only when it changes, so the tree keeps no CSSOM wrapper per block, and the block notifier shares one empty props record and one inactive field slice across blocks.

Breaking: yes — for vanilla hosts whose CSS relied on the tree's shape: selectors that assume blocks and list groups are direct children of `[data-pen-editor-blocks-host]` (`>`, `+`, `:nth-child`) now see chunk boundaries, chunks are the containing block for absolutely positioned descendants of blocks, and a selector through the removed wrapper (`[data-pen-editor-block] > div > [data-pen-inline-content]`, `[data-pen-editor-block] > [data-block-type] > [data-pen-inline-content]`) no longer matches a text block (use `[data-pen-editor-block] > [data-pen-inline-content]`). React and Vue render their own trees and are unchanged.
