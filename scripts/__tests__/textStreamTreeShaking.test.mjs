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
// level tree shaking can drop the stream writer.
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

const WRITER = [
	/\bfunction openEditorTextStream\b/,
	/\bfunction createTextStreamWriter\b/,
];

test("ST10: an editor bundle that never references textStreamExtension does not bundle the stream writer", async () => {
	const output = await bundleCore(
		`import { createEditor } from "./dist/prod/index.mjs";
export const editor = createEditor({});
export const writer = editor.openTextStream({ blockId: "b" }, { origin: "ai" });`,
	);
	assert.match(output, /\bcreateEditor\b/);
	assert.match(output, /"text-stream-unavailable"/);
	for (const marker of WRITER) {
		assert.doesNotMatch(output, marker);
	}
});

test("ST10: installing textStreamExtension bundles the stream writer", async () => {
	const output = await bundleCore(
		`import { createEditor, textStreamExtension } from "./dist/prod/index.mjs";
export const editor = createEditor({ extensions: [textStreamExtension()] });`,
	);
	for (const marker of WRITER) {
		assert.match(output, marker);
	}
});
