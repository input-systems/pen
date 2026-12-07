---
"@input/pen-schema": patch
---

Every block, mark and inline-node definition is now tree-shakeable (API7). A host that builds its own schema from named definitions, for example `new SchemaRegistryImpl({ blocks: [paragraph, heading, bulletListItem, numberedListItem], inlines: [bold, italic, code] })`, no longer bundles the default blocks it does not import (tables, images, callouts, toggles, colour marks, mentions and the rest). `createDefaultSchema()` and `defaultSchema` are unchanged. The image block now passes its accessibility spec as `config.a11y` instead of through the chained `.a11y()` call; the resulting definition is the same.

Breaking: no
