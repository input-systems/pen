---
"@input/pen-dom": patch
---

Less memory after opening a large document. A block subscriber is now called with its block id, so `mountEditor`'s tree uses one function for every block and the block notifier holds a single subscriber without a `Set` (SCALE4). `BlockNotifier.unsubscribeBlock(blockId, onChange)` is new and optional: `createBlockNotifier` implements it (its return type says so), and `mountEditor`'s tree falls back to the handle `subscribeBlock` returns when a notifier lacks it. Subscribers that ignore their argument are unaffected.

Breaking: no — a host that implements the `BlockNotifier` interface itself keeps compiling and working without `unsubscribeBlock`.
