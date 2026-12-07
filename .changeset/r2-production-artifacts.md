---
"@input/pen": minor
"@input/pen-autoformat": minor
"@input/pen-core": minor
"@input/pen-dom": minor
"@input/pen-interop": minor
"@input/pen-schema": minor
"@input/pen-shortcuts": minor
"@input/pen-types": minor
"@input/pen-undo": minor
"@input/pen-yjs": minor
---

Production builds ship less code (API7). The editing runtime packages publish a second ESM build under `dist/prod/`, exposed as a `production` condition in every `import` export, which webpack 5 in production mode and Vite builds resolve on their own (esbuild and Rollup when the condition is configured). It strips diagnostic prose and mangles package-private `_`-prefixed properties: about 5.3 KB gzip off an editor bundle. Module-level constants that an editor may never use (the review stylesheet, the AI egress and command facets, frozen vocabularies) are now annotated pure, so bundlers drop them when unused, and the editor-chrome stylesheet text no longer carries a CSS comment. The default artifact, which Node, tests, and dev servers load, keeps every diagnostic's prose.

Breaking: yes — in a production bundle a `diagnostic` event's `message` is its `code` and `remediation` is omitted (CH5). Branch on `code`, or resolve the default condition if production diagnostics must carry prose.
