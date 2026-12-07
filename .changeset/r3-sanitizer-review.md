---
"@input/pen-interop": patch
---

Security review fixes for the browser HTML sanitizer (SEC3).

- The stylesheet pre-pass reads each CSS statement once. A pasted `<style>` of whitespace followed by semicolons was scanned quadratically, so about 1 MB of it froze the tab for over a minute; it is now linear. Both backends share this pre-pass.
- The browser backend parses through a private Trusted Types policy named `pen-html`. On a page that enforces Trusted Types, HTML paste and import threw before; such a host now lists `pen-html` in its `trusted-types` CSP directive, as it listed `dompurify` before.

Breaking: no
