/**
 * Production artifacts (API7): every runtime package publishes a second ESM
 * build under `dist/prod/`, selected by the `production` export condition
 * that webpack 5 (mode: production), Vite builds, and esbuild/Rollup with the
 * condition set resolve. The default (`import`) artifact is unchanged and is
 * what Node, tests, and development servers load.
 *
 * The production artifact differs from the default one in exactly two ways:
 *
 * 1. Diagnostic prose is stripped (CH5). In an object literal that carries a
 *    `code` property and one of `level`, `severity`, `source`, or
 *    `remediation`, a `message` whose value is a string or template literal
 *    (or a `+` chain of them) becomes the object's `code` value, and a prose
 *    `remediation` is removed. Codes, levels, sources, and every structured
 *    field (`blockId`, `op`, `error`, ...) are kept, so a host can still
 *    branch on and look up every diagnostic. A function whose TSDoc carries
 *    `@diagnosticProse <code>` builds a diagnostic's message (a validator
 *    whose non-null result is also its verdict): every prose `return` in its
 *    own body returns `"<code>"` instead, so the verdict is unchanged and
 *    the prose is gone.
 * 2. Package-private underscore properties are mangled to short names. A name
 *    is eligible only if it is `_`-prefixed, appears in exactly one workspace
 *    package's sources, never appears inside a string or template literal in
 *    any workspace source, is not used by Yjs, lib0, or DOMPurify, and is
 *    not part of the package's published declarations except as a `private`
 *    member. Each package's short names carry its own tag (`$c...` for core,
 *    `$d...` for dom), so two packages can never mint the same name, and a
 *    host that mixes production and default artifacts of different packages
 *    cannot observe a mismatch: only package-private names change.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);

const SKIP_DIRS = new Set([
	"node_modules",
	"dist",
	"coverage",
	".turbo",
	".git",
	"playwright-report",
	"test-results",
]);
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|vue)$/;
/**
 * Files a build writes next to its config and deletes when it is done (tsup's
 * bundled config, Vite's timestamped config). They are not sources, and under
 * a parallel build they come and go while another package scans: counting
 * them made the cache depend on build timing, and reading one could fail.
 */
const TRANSIENT_BUILD_FILE =
	/\.(?:bundled_[A-Za-z0-9]+|timestamp-[A-Za-z0-9-]+)\.[cm]?js$/;
const UNDERSCORE_NAME = /\b_[A-Za-z][A-Za-z0-9_$]*\b/g;
const STRING_OR_TEMPLATE = /(["'`])(?:(?!\1)[^\\\n]|\\[\s\S])*\1/g;
const PROPERTY_NAME =
	/(?:\.|\?\.)\s*(_[A-Za-z][A-Za-z0-9_$]*)\b|^\s*(?:(?:private|protected|public|readonly|static|declare|override|abstract)\s+)*(_[A-Za-z][A-Za-z0-9_$]*)\s*[?!]?\s*[:=(;<]/gm;
/** Third-party runtime code whose own `_`-prefixed properties Pen touches. */
const FOREIGN_PACKAGES =
	/^(?:yjs|lib0|y-protocols|dompurify|isomorphic-dompurify)@/;
const DIAGNOSTIC_MARKERS = new Set([
	"level",
	"severity",
	"source",
	"remediation",
]);

function walk(directory, out, accept) {
	if (!existsSync(directory)) return out;
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		if (SKIP_DIRS.has(entry.name)) continue;
		const entryPath = path.join(directory, entry.name);
		if (entry.isDirectory()) walk(entryPath, out, accept);
		else if (entry.isFile() && accept(entryPath)) out.push(entryPath);
	}
	return out;
}

function workspacePackageDirs(repoRoot) {
	const dirs = [];
	(function scan(directory) {
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			if (
				!entry.isDirectory() ||
				SKIP_DIRS.has(entry.name) ||
				entry.name === "src"
			)
				continue;
			const entryPath = path.join(directory, entry.name);
			if (existsSync(path.join(entryPath, "package.json")))
				dirs.push(entryPath);
			scan(entryPath);
		}
	})(path.join(repoRoot, "packages"));
	for (const extra of [
		"playground",
		"examples/react",
		"examples/vue",
		"examples/vanilla",
	]) {
		if (existsSync(path.join(repoRoot, extra, "package.json")))
			dirs.push(path.join(repoRoot, extra));
	}
	return dirs.sort();
}

function sourceFilesOf(packageDir, nestedPackageDirs) {
	return walk(
		packageDir,
		[],
		(file) =>
			SOURCE_FILE.test(file) &&
			!file.endsWith(".d.ts") &&
			!TRANSIENT_BUILD_FILE.test(file),
	).filter(
		(file) =>
			!nestedPackageDirs.some(
				(nested) =>
					nested !== packageDir && file.startsWith(nested + path.sep),
			),
	);
}

function isTestFile(file) {
	return (
		file.includes(`${path.sep}__tests__${path.sep}`) ||
		/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)
	);
}

/**
 * Mangle tags per package. A package's short names all start with `$<tag>`,
 * so two packages can never mint the same name, whatever each one's build
 * sees of the other. A package that publishes a production artifact must be
 * listed here.
 */
export const MANGLE_TAGS = {
	"@input/pen": "p",
	"@input/pen-autoformat": "f",
	"@input/pen-core": "c",
	"@input/pen-dom": "d",
	"@input/pen-interop": "i",
	"@input/pen-schema": "s",
	"@input/pen-shortcuts": "k",
	"@input/pen-types": "t",
	"@input/pen-undo": "u",
	"@input/pen-yjs": "y",
};

/**
 * The mangle cache for one package: `{ [name]: shortName }` for its eligible
 * names. Eligibility reads every workspace source (deterministic) and only
 * this package's own declarations, which its default build has just written.
 */
export function computeMangleCache(packageName, repoRoot = REPO_ROOT) {
	const tag = MANGLE_TAGS[packageName];
	if (!tag) {
		throw new Error(
			`production-artifact: no mangle tag for ${packageName}; add one to MANGLE_TAGS`,
		);
	}
	const packageDirs = workspacePackageDirs(repoRoot);
	const packagesByName = new Map();
	const inStrings = new Set();
	const occurrences = new Map();
	let ownDir = null;
	const ownProperties = new Set();

	for (const dir of packageDirs) {
		const name =
			JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"))
				.name ?? dir;
		const isOwn = name === packageName;
		if (isOwn) ownDir = dir;
		for (const file of sourceFilesOf(dir, packageDirs)) {
			const text = readFileSync(file, "utf8");
			for (const match of text.matchAll(UNDERSCORE_NAME)) {
				const users = packagesByName.get(match[0]) ?? new Set();
				users.add(name);
				packagesByName.set(match[0], users);
				if (isOwn)
					occurrences.set(
						match[0],
						(occurrences.get(match[0]) ?? 0) + 1,
					);
			}
			for (const literal of text.matchAll(STRING_OR_TEMPLATE)) {
				for (const inner of literal[0].matchAll(UNDERSCORE_NAME))
					inStrings.add(inner[0]);
			}
			if (!isOwn || isTestFile(file)) continue;
			for (const match of text.matchAll(PROPERTY_NAME))
				ownProperties.add(match[1] ?? match[2]);
		}
	}
	if (!ownDir)
		throw new Error(
			`production-artifact: ${packageName} is not a workspace package`,
		);

	// Published declarations: a `_name` a host can see as anything but `private` is public.
	const nonPrivateDeclared = new Set();
	for (const declaration of walk(path.join(ownDir, "dist"), [], (file) =>
		/\.d\.[cm]?ts$/.test(file),
	)) {
		for (const line of readFileSync(declaration, "utf8").split("\n")) {
			if (/^\s*private\s/.test(line)) continue;
			for (const match of line.matchAll(UNDERSCORE_NAME))
				nonPrivateDeclared.add(match[0]);
		}
	}

	const foreign = new Set();
	const store = path.join(repoRoot, "node_modules/.pnpm");
	if (existsSync(store)) {
		for (const entry of readdirSync(store)) {
			if (!FOREIGN_PACKAGES.test(entry)) continue;
			for (const file of walk(
				path.join(store, entry, "node_modules"),
				[],
				(f) => /\.[cm]?js$/.test(f),
			)) {
				for (const match of readFileSync(file, "utf8").matchAll(
					UNDERSCORE_NAME,
				))
					foreign.add(match[0]);
			}
		}
	}

	const eligible = [...ownProperties].filter(
		(property) =>
			packagesByName.get(property)?.size === 1 &&
			!inStrings.has(property) &&
			!foreign.has(property) &&
			!nonPrivateDeclared.has(property),
	);
	// Most frequent first, so the most used names get the shortest replacements.
	eligible.sort(
		(a, b) =>
			(occurrences.get(b) ?? 0) - (occurrences.get(a) ?? 0) ||
			(a < b ? -1 : 1),
	);
	const cache = {};
	eligible.forEach((name, index) => {
		cache[name] = `$${tag}${shortSuffix(index)}`;
	});
	return cache;
}

const ALPHABET =
	"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** `a`, `b`, ... `9`, `aa`, ...: appended to `$<tag>`, which keeps them clear of every DOM, Yjs, and Pen name. */
function shortSuffix(index) {
	let suffix = "";
	let rest = index;
	do {
		suffix = ALPHABET[rest % ALPHABET.length] + suffix;
		rest = Math.floor(rest / ALPHABET.length) - 1;
	} while (rest >= 0);
	return suffix;
}

/**
 * A message-building expression: string and template literals, and `+`,
 * `??`, `||`, and `?:` combinations in which at least one operand is a
 * literal and the rest only read values or call message formatters.
 */
function isProse(ts, node) {
	if (
		ts.isStringLiteral(node) ||
		ts.isNoSubstitutionTemplateLiteral(node) ||
		ts.isTemplateExpression(node)
	) {
		return true;
	}
	if (ts.isParenthesizedExpression(node)) return isProse(ts, node.expression);
	if (ts.isConditionalExpression(node)) {
		return (
			(isProse(ts, node.whenTrue) || isProse(ts, node.whenFalse)) &&
			isProseOperand(ts, node.whenTrue) &&
			isProseOperand(ts, node.whenFalse)
		);
	}
	if (ts.isBinaryExpression(node)) {
		const operator = node.operatorToken.kind;
		const combines =
			operator === ts.SyntaxKind.PlusToken ||
			operator === ts.SyntaxKind.QuestionQuestionToken ||
			operator === ts.SyntaxKind.BarBarToken;
		return (
			combines &&
			(isProse(ts, node.left) || isProse(ts, node.right)) &&
			isProseOperand(ts, node.left) &&
			isProseOperand(ts, node.right)
		);
	}
	return false;
}

function isProseOperand(ts, node) {
	return (
		isProse(ts, node) ||
		ts.isIdentifier(node) ||
		ts.isPropertyAccessExpression(node) ||
		ts.isCallExpression(node)
	);
}

const DIAGNOSTIC_PROSE_TAG = "diagnosticProse";

/** The `<code>` of a function's `@diagnosticProse <code>` TSDoc tag, or null. */
function diagnosticProseCode(ts, node) {
	for (const tag of ts.getJSDocTags(node)) {
		if (tag.tagName.text !== DIAGNOSTIC_PROSE_TAG) continue;
		const comment =
			typeof tag.comment === "string"
				? tag.comment
				: ts.getTextOfJSDocComment(tag.comment);
		const code = comment?.trim().split(/\s+/)[0];
		if (!code) {
			throw new Error(
				`@${DIAGNOSTIC_PROSE_TAG} needs a diagnostic code on ${node.name?.text ?? "a function"}`,
			);
		}
		return code;
	}
	return null;
}

/** Prose `return` expressions in a function body, not in nested functions. */
function collectProseReturns(ts, node, onReturn) {
	if (
		ts.isReturnStatement(node) &&
		node.expression &&
		isProse(ts, node.expression)
	) {
		onReturn(node.expression);
		return;
	}
	if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
	ts.forEachChild(node, (child) => collectProseReturns(ts, child, onReturn));
}

function propertyName(ts, property) {
	if (ts.isShorthandPropertyAssignment(property)) return property.name.text;
	if (!ts.isPropertyAssignment(property)) return null;
	if (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
		return property.name.text;
	return null;
}

/**
 * Strip diagnostic prose from one TypeScript source text. Returns the input
 * unchanged when nothing matches. Exported for tests.
 */
export function stripDiagnosticProse(sourceText, fileName = "source.ts") {
	if (
		!sourceText.includes("message") &&
		!sourceText.includes("remediation") &&
		!sourceText.includes(DIAGNOSTIC_PROSE_TAG)
	)
		return sourceText;
	const ts = require("typescript");
	const sourceFile = ts.createSourceFile(
		fileName,
		sourceText,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX,
	);
	const edits = [];

	const visit = (node) => {
		const proseCode = ts.isFunctionDeclaration(node)
			? diagnosticProseCode(ts, node)
			: null;
		if (proseCode !== null && node.body) {
			collectProseReturns(ts, node.body, (expression) => {
				edits.push([
					expression.getStart(sourceFile),
					expression.end,
					JSON.stringify(proseCode),
				]);
			});
		}
		if (ts.isObjectLiteralExpression(node)) {
			const byName = new Map();
			for (const property of node.properties) {
				const name = propertyName(ts, property);
				if (name) byName.set(name, property);
			}
			const code = byName.get("code");
			const isDiagnostic =
				code &&
				[...DIAGNOSTIC_MARKERS].some((marker) => byName.has(marker));
			if (isDiagnostic) {
				const message = byName.get("message");
				if (
					message &&
					ts.isPropertyAssignment(message) &&
					isProse(ts, message.initializer)
				) {
					const codeValue = ts.isShorthandPropertyAssignment(code)
						? code.name
						: code.initializer;
					const replacement =
						ts.isStringLiteral(codeValue) ||
						ts.isNoSubstitutionTemplateLiteral(codeValue) ||
						ts.isIdentifier(codeValue) ||
						(ts.isPropertyAccessExpression(codeValue) &&
							!codeValue.questionDotToken)
							? codeValue.getText(sourceFile)
							: '""';
					edits.push([
						message.initializer.getStart(sourceFile),
						message.initializer.end,
						replacement,
					]);
				}
				const remediation = byName.get("remediation");
				if (
					remediation &&
					ts.isPropertyAssignment(remediation) &&
					isProse(ts, remediation.initializer)
				) {
					// Remove `remediation: ...` and the comma that separates it from the next property.
					const properties = node.properties;
					const index = properties.indexOf(remediation);
					const start = remediation.getStart(sourceFile);
					const end =
						index < properties.length - 1
							? properties[index + 1].getStart(sourceFile)
							: remediation.end;
					let cut = end;
					if (index === properties.length - 1) {
						const after = sourceText
							.slice(remediation.end)
							.match(/^\s*,/);
						if (after) cut = remediation.end + after[0].length;
					}
					edits.push([start, cut, ""]);
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	if (edits.length === 0) return sourceText;

	edits.sort((a, b) => b[0] - a[0]);
	let output = sourceText;
	let lastStart = Number.POSITIVE_INFINITY;
	for (const [start, end, replacement] of edits) {
		if (end > lastStart) continue; // nested edit already covered by an outer one
		output = output.slice(0, start) + replacement + output.slice(end);
		lastStart = start;
	}
	return output;
}

/** esbuild plugin that applies {@link stripDiagnosticProse} to every TypeScript source it loads. */
export function stripDiagnosticProsePlugin() {
	return {
		name: "pen-strip-diagnostic-prose",
		setup(build) {
			build.onLoad({ filter: /\.(?:ts|tsx|mts|cts)$/ }, (args) => {
				if (args.path.includes(`${path.sep}node_modules${path.sep}`))
					return undefined;
				const text = readFileSync(args.path, "utf8");
				const contents = stripDiagnosticProse(text, args.path);
				return {
					contents,
					loader: args.path.endsWith("x") ? "tsx" : "ts",
				};
			});
		},
	};
}

/**
 * The tsup options for a package's production artifact, derived from its
 * default tsup options: ESM only, `dist/prod/`, no declarations (the default
 * artifact's declarations describe both), prose stripped, package-private
 * underscore properties mangled.
 */
export function productionArtifactConfig(options, packageName) {
	const cache = computeMangleCache(packageName);
	const names = Object.keys(cache);
	// Mangle-cache keys are identifiers, but escape every RegExp
	// metacharacter so the pattern matches each name literally.
	const escape = (name) => name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
	const mangleProps =
		names.length > 0
			? new RegExp(`^(?:${names.map(escape).join("|")})$`)
			: undefined;
	const baseEsbuildOptions = options.esbuildOptions;
	return {
		...options,
		format: ["esm"],
		dts: false,
		outDir: "dist/prod",
		clean: true,
		sourcemap: false,
		esbuildPlugins: [
			...(options.esbuildPlugins ?? []),
			stripDiagnosticProsePlugin(),
		],
		esbuildOptions(esbuildOptions, context) {
			baseEsbuildOptions?.(esbuildOptions, context);
			if (mangleProps) {
				esbuildOptions.mangleProps = mangleProps;
				esbuildOptions.mangleQuoted = false;
				esbuildOptions.mangleCache = { ...cache };
			}
		},
		outExtension() {
			return { js: ".mjs" };
		},
	};
}
