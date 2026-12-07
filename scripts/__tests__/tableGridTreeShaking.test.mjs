import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);
const CORE_ROOT = path.join(REPO_ROOT, "packages/core");

// esbuild comes with tsup, a root dependency. The bundles read core's built
// production artifact (`pnpm build`), which is one module, so only statement
// level tree shaking can drop the grid executor.
const requireFromTsup = createRequire(
	createRequire(import.meta.url).resolve("tsup"),
);
const { build } = requireFromTsup("esbuild");

async function bundleCore(contents) {
	const result = await build({
		stdin: { contents, resolveDir: CORE_ROOT, loader: "js" },
		bundle: true,
		write: false,
		format: "esm",
		platform: "neutral",
		external: ["@input/pen-types", "@input/pen-yjs"],
		logLevel: "silent",
	});
	return result.outputFiles[0].text;
}

const EXECUTOR = /\bTableGridExecutor = class\b/;

test("API9: an editor whose schema has no table block does not bundle the grid executor", async () => {
	const output = await bundleCore(
		`import { createEditor, defineBlock, SchemaRegistryImpl } from "./dist/prod/index.mjs";
const paragraph = defineBlock("paragraph", { content: "inline" });
export const editor = createEditor({ schema: new SchemaRegistryImpl({ blocks: [paragraph] }) });`,
	);
	assert.match(output, /\bcreateEditor\b/);
	assert.doesNotMatch(output, EXECUTOR);
});

test("API9: naming tableGrid on a block definition bundles the grid executor", async () => {
	const output = await bundleCore(
		`import { createEditor, defineBlock, SchemaRegistryImpl, tableGrid } from "./dist/prod/index.mjs";
const table = defineBlock("table", { content: "table", grid: tableGrid });
export const editor = createEditor({ schema: new SchemaRegistryImpl({ blocks: [table] }) });`,
	);
	assert.match(output, EXECUTOR);
});
