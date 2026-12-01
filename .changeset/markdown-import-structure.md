---
"@input/pen-ingest": patch
"@input/pen-interop": patch
---

Markdown import no longer joins or drops text inside containers (IOP12): hard breaks import as `\n`, blockquote paragraphs and nested quotes become separate lines, a list item's later paragraphs and code blocks import as blocks after the item, and footnotes stay as literal text. HTML export writes `\n` as `<br>` outside code blocks and keeps an ordered list's `start` (`<ol start="5">`).

Breaking: no
