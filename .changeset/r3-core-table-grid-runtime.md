---
"@input/pen-core": minor
---

The table grid executor now comes from the table block definition (API9). `@input/pen-core` exports it as `tableGrid`; a `content: "table"` block definition names it as `grid` (`BlockSchema.grid`, new optional field, `GridContentRuntime` type), and `@input/pen-schema`'s `table` block does. The apply pipeline creates the executor on first use, so an editor whose schema has no table block no longer bundles it (about 1 KB gzip). Table behavior with the default schema is unchanged.

Breaking: yes — a host that defines its own `content: "table"` block must add `grid: tableGrid` (imported from `@input/pen-core`). Without it, grid ops, cell-text writes and column writes on that block are dropped with a `grid-runtime-missing` warn diagnostic.
