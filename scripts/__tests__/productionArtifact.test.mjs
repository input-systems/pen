import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
	computeMangleCache,
	MANGLE_TAGS,
	stripDiagnosticProse,
} from "../build/production-artifact.mjs";

const REPO_ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);

test("API7/CH5: a diagnostic's prose message becomes its code and its remediation is dropped", () => {
	const input = `emit({
	code: "PEN_X_001",
	level: "warn",
	source: "apply",
	message: \`Block "\${blockId}" was dropped.\`,
	remediation: "Do " + "something else.",
	blockId,
});`;
	const output = stripDiagnosticProse(input);
	assert.match(output, /message: "PEN_X_001"/);
	assert.doesNotMatch(output, /remediation/);
	assert.doesNotMatch(output, /was dropped/);
	assert.match(output, /blockId,\n\}\);$/);
});

test("API7/CH5: a trailing remediation is removed with its comma, and a code identifier is reused", () => {
	const output = stripDiagnosticProse(
		`const d = { code: CODE, severity: "error", message: "long prose", remediation: cond ? "a" : \`b \${c}\` };`,
	);
	assert.equal(
		output,
		`const d = { code: CODE, severity: "error", message: CODE,  };`,
	);
});

test("API7/CH5: shorthand codes, label objects, and ?? fallbacks are covered", () => {
	assert.equal(
		stripDiagnosticProse(
			`f({ code, source: "x", message: format(op) ?? "fallback" });`,
		),
		`f({ code, source: "x", message: code });`,
	);
	assert.equal(
		stripDiagnosticProse(
			`f({ code: labels.code, level: "error", message: "threw" });`,
		),
		`f({ code: labels.code, level: "error", message: labels.code });`,
	);
	assert.equal(
		stripDiagnosticProse(
			`f({ code: next(), level: "error", message: "threw" });`,
		),
		`f({ code: next(), level: "error", message: "" });`,
	);
});

test("API7/CH5: objects that are not diagnostics, and non-prose messages, are left alone", () => {
	const untouched = [
		`f({ message: "no code here", level: "warn" });`,
		`f({ code: "x", message: "a code but no diagnostic marker" });`,
		`f({ code: "x", level: "warn", message: error.message });`,
		`f({ code: "x", level: "warn", message: describe(op) });`,
		`f({ code: "x", level: "warn", message: \`\${a}\` + b() + c, detail: "kept" });`.replace(
			"+ c",
			"+ c ? 1 : 2",
		),
	];
	for (const source of untouched) {
		assert.equal(stripDiagnosticProse(source), source);
	}
});

test("API7/CH5: a @diagnosticProse function returns its code instead of prose, and keeps null and nested returns", () => {
	const input = `/** Says why. @diagnosticProse malformed-op */
function why(op) {
	if (!op) return "op must be an object";
	switch (op.type) {
		case "a":
			return \`\${op.type} requires a blockId\`;
		default:
			return null;
	}
	const inner = () => "nested prose";
	return inner;
}
function other() { return "kept prose"; }`;
	const output = stripDiagnosticProse(input);
	assert.equal((output.match(/return "malformed-op";/g) ?? []).length, 2);
	assert.doesNotMatch(output, /requires a blockId|must be an object/);
	assert.match(output, /return null;/);
	assert.match(output, /"nested prose"/);
	assert.match(output, /return inner;/);
	assert.match(output, /"kept prose"/);
	assert.throws(
		() => stripDiagnosticProse("/** @diagnosticProse */\nfunction f() { return \"x\"; }"),
		/needs a diagnostic code/,
	);
});

test("API7: mangle caches are deterministic, package-tagged, and never collide across packages", () => {
	const seen = new Map();
	for (const [packageName, tag] of Object.entries(MANGLE_TAGS)) {
		const cache = computeMangleCache(packageName);
		assert.deepEqual(computeMangleCache(packageName), cache);
		for (const [name, short] of Object.entries(cache)) {
			assert.match(name, /^_[A-Za-z]/);
			assert.ok(
				short.startsWith(`$${tag}`),
				`${packageName}: ${name} -> ${short}`,
			);
			assert.ok(
				!seen.has(short),
				`${short} minted twice (${seen.get(short)} and ${packageName})`,
			);
			seen.set(short, packageName);
		}
	}
	assert.ok(seen.size > 0);
});

test("API7: a build's transient config bundles are not sources, so the cache does not depend on build timing", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pen-mangle-"));
	try {
		const writePackage = (dir, name, files) => {
			mkdirSync(path.join(root, "packages", dir, "src"), { recursive: true });
			writeFileSync(
				path.join(root, "packages", dir, "package.json"),
				JSON.stringify({ name }),
			);
			for (const [file, text] of Object.entries(files))
				writeFileSync(path.join(root, "packages", dir, file), text);
		};
		writePackage("core", "@input/pen-core", {
			"src/index.ts": "export class A { private _owned = 1; read() { return this._owned; } }\n",
		});
		writePackage("dom", "@input/pen-dom", {
			"src/index.ts": "export const b = 1;\n",
		});
		const settled = computeMangleCache("@input/pen-core", root);
		assert.ok("_owned" in settled);
		// What tsup leaves next to a config while another package builds.
		writeFileSync(
			path.join(root, "packages", "dom", "tsup.prod.config.bundled_ab12cd34.mjs"),
			"x._owned = 2;\n",
		);
		writeFileSync(
			path.join(root, "packages", "dom", "vite.config.ts.timestamp-1733500000000-abc123.mjs"),
			"x._owned = 3;\n",
		);
		assert.deepEqual(computeMangleCache("@input/pen-core", root), settled);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("API7: every package with a production build exposes it under the production condition, and only there", () => {
	for (const packageName of Object.keys(MANGLE_TAGS)) {
		const dir = findPackageDir(packageName);
		assert.ok(
			existsSync(path.join(dir, "tsup.prod.config.ts")),
			`${packageName} has tsup.prod.config.ts`,
		);
		const manifest = JSON.parse(
			readFileSync(path.join(dir, "package.json"), "utf8"),
		);
		assert.match(
			manifest.scripts.build,
			/tsup --config tsup\.prod\.config\.ts/,
		);
		for (const [subpath, value] of Object.entries(manifest.exports)) {
			if (typeof value !== "object" || !value.import) continue;
			const keys = Object.keys(value.import);
			assert.deepEqual(
				keys,
				["types", "production", "default"],
				`${packageName} ${subpath}`,
			);
			assert.equal(
				value.import.production,
				value.import.default.replace("./dist/", "./dist/prod/"),
			);
			assert.equal(value.require.production, undefined);
		}
		// Package-internal `imports` (interop's `#html-parse`) must follow the
		// same condition, or a production entry pulls in the dev chunks too.
		for (const [specifier, value] of Object.entries(
			manifest.imports ?? {},
		)) {
			for (const branch of [value, value.browser].filter(Boolean)) {
				if (typeof branch.import !== "object") {
					assert.fail(
						`${packageName} ${specifier}: import has no production condition`,
					);
				}
				assert.deepEqual(Object.keys(branch.import), [
					"production",
					"default",
				]);
				assert.equal(
					branch.import.production,
					branch.import.default.replace("./dist/", "./dist/prod/"),
				);
				assert.equal(typeof branch.require, "string");
			}
		}
	}
});

function findPackageDir(packageName) {
	const candidates = [
		"packages/types",
		"packages/crdt/yjs",
		"packages/core",
		"packages/rendering/dom",
		"packages/schema",
		"packages/pen",
		"packages/extensions/undo",
		"packages/extensions/autoformat",
		"packages/extensions/shortcuts",
		"packages/extensions/interop",
	];
	for (const candidate of candidates) {
		const dir = path.join(REPO_ROOT, candidate);
		const manifest = JSON.parse(
			readFileSync(path.join(dir, "package.json"), "utf8"),
		);
		if (manifest.name === packageName) return dir;
	}
	throw new Error(`no workspace package named ${packageName}`);
}
