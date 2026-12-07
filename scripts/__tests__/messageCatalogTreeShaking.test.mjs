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

// esbuild comes with tsup, a root dependency. The bundle reads the built
// production artifacts of core and types (`pnpm build`).
const requireFromTsup = createRequire(
	createRequire(import.meta.url).resolve("tsup"),
);
const { build } = requireFromTsup("esbuild");

test("LOC1: an editor bundle carries the core message catalog but not the UI catalog", async () => {
	const result = await build({
		stdin: {
			contents: `import { createEditor, resolveEditorMessage } from "./dist/prod/index.mjs";
export const editor = createEditor({});
export const label = resolveEditorMessage(editor, "pen.editor.label");`,
			resolveDir: CORE_ROOT,
			loader: "js",
		},
		bundle: true,
		write: false,
		format: "esm",
		platform: "neutral",
		conditions: ["production", "module"],
		external: ["@input/pen-yjs", "yjs"],
		logLevel: "silent",
	});
	const output = result.outputFiles[0].text;
	assert.match(output, /"pen\.selection\.blocksSelected"/);
	for (const uiKey of [
		"pen.ai.review.accept",
		"pen.search.input.placeholder",
		"pen.table.addRow",
		"pen.slash.input.placeholder",
	]) {
		assert.ok(!output.includes(`"${uiKey}"`), `UI key bundled: ${uiKey}`);
	}
});
