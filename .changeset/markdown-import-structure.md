---
"@input/pen-core": patch
"@input/pen-ingest": patch
"@input/pen-interop": patch
"@input/pen-markdown": patch
"@input/pen-schema": patch
"@input/pen-dom": patch
"@input/pen-react": patch
"@input/pen-vue": patch
---

Keep nested quotes, paragraphs and fenced code inside their Markdown quotes and list items. Preserve hard breaks and literal footnote labels on import. Preserve ordered list start numbers and line breaks in HTML. Table column alignment now carries through Markdown and HTML and displays in React and Vue.

Vue and vanilla avoid extra document reads when rendering list items without children.

Breaking: no
