import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);
const SCHEMA_ROOT = path.join(REPO_ROOT, "packages/schema");

// esbuild is not a root dependency; tsup (which is) brings it. The bundles
// below read the built production artifact (`pnpm build`), because tsup
// merges the block modules into one chunk, where only pure annotations let
// a bundler drop the definitions a host does not import.
const requireFromTsup = createRequire(
	createRequire(import.meta.url).resolve("tsup"),
);
const { build } = requireFromTsup("esbuild");

async function bundleSchemaEntry(contents) {
	const result = await build({
		stdin: { contents, resolveDir: SCHEMA_ROOT, loader: "js" },
		bundle: true,
		write: false,
		minify: false,
		format: "esm",
		platform: "neutral",
		external: ["@input/*"],
		logLevel: "silent",
	});
	return result.outputFiles[0].text;
}

test("API7: a schema built from named block defs does not ship the other default blocks", async () => {
	const output = await bundleSchemaEntry(
		`import { paragraph, heading, bold } from "./dist/prod/index.mjs";
export const blocks = [paragraph, heading];
export const inlines = [bold];`,
	);
	assert.match(output, /"paragraph"/);
	assert.match(output, /"heading"/);
	for (const unused of [
		"Data table with rows and columns",
		"Embedded image",
		"Callout severity",
		"Nested document title",
		"CSS background-color value",
		"Referenced entity ID",
	]) {
		assert.ok(
			!output.includes(unused),
			`unused default definition kept: ${unused}`,
		);
	}
});

test("API7: the default schema still carries every default block", async () => {
	const output = await bundleSchemaEntry(
		`export { createDefaultSchema } from "./dist/prod/index.mjs";`,
	);
	for (const kept of [
		"Data table with rows and columns",
		"Embedded image",
		"Callout severity",
	]) {
		assert.ok(output.includes(kept), `default definition missing: ${kept}`);
	}
});
