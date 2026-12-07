---
"@input/pen-interop": patch
---

Browser builds parse pasted HTML with the browser's own `DOMParser` instead of `htmlparser2` (package-private `#html-parse` subpath import, `browser` condition); DOMPurify still sanitizes on every backend and headless builds keep `htmlparser2`. A browser bundle of `./html` no longer carries `htmlparser2`, `entities`, `domhandler`, `domutils` or `dom-serializer`. `exportPlainText` and the JSON exporter read top-level blocks and children from the document state's indexes, so exporting n blocks is linear instead of quadratic (10,000 blocks: about 36 s to 32 ms).

Breaking: no
