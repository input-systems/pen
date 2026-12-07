---
"@input/pen-interop": patch
---

Browser builds (the `browser` export condition) sanitize pasted and imported HTML without DOMPurify: `sanitizeHTML` walks an inert `DOMParser` document and enforces the same SEC3 allowlist, attribute hook, URI rules, `ATTR_VALUE_BREAKOUT` check and `FORBID_CONTENTS` set that DOMPurify enforces headless, so a browser bundle of `./html` no longer carries DOMPurify (about 12 KB gzip). Headless builds keep DOMPurify. The walk reads and moves nodes only through prototype accessors, so a `<form>` whose named controls shadow DOM properties (DOM clobbering) can neither hide children from it nor make it throw; clobbered forms are dropped with their content, as DOMPurify drops them, and a removed `is` attribute is left empty, as DOMPurify leaves it. The stylesheet pre-pass on every backend reads the untrusted document the same way, which fixes a `TypeError` that made HTML paste fail when a class rule matched a form with a control named `getAttribute` or `setAttribute`.

In browser builds `sanitizeHTML` output can differ from DOMPurify's as text only: input without `<` is re-serialized rather than returned verbatim, and a text-only element whose escaped text looks like markup next to a comment keeps its text where DOMPurify removes the element. Imported blocks are identical.

Breaking: no
