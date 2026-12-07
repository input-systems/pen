---
"@input/pen-dom": minor
---

`mountEditor`'s document tree renders a text block without children as one element: the `div[data-pen-editor-block]` block host now carries `data-pen-inline-content`, `data-pen-field-editor-surface`, `data-block-type` and the RI5 inline style itself, instead of wrapping a `span[data-pen-inline-content]` child. At 10,000 blocks this removes 10,000 elements with their layout boxes and styles, about 5.1 MiB of renderer memory after open in the 10k-block marketing benchmark (71.8 to 66.7 MiB). Containers with an inline title and blocks without inline content keep their separate type host. The React and Vue bindings are unchanged.

Breaking: yes — for vanilla `mountEditor` hosts whose CSS or scripts select a text block's inline content as a child of the block host (`[data-pen-editor-block] > [data-block-type]`, `[data-pen-editor-block] > [data-pen-inline-content]`, or a `span` under the block). Descendant queries break the same way: `block.querySelector("[data-pen-inline-content]")` and `[data-block-id="x"] [data-pen-inline-content]` now return nothing for such blocks. Select `[data-pen-editor-block][data-block-type]` as well, or match the block host itself (`block.matches("[data-pen-inline-content]") ? block : block.querySelector("[data-pen-inline-content]")`). The repo's own conformance helpers needed this change in 26 files.
