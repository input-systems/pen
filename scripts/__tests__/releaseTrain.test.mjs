import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parse } from "yaml";

import {
	choosePublishTag,
	getReleaseNotes,
	planRelease,
	pushReleaseTags,
} from "../release-train.mjs";

const execFileAsync = promisify(execFile);
const changesetsCli = fileURLToPath(
	new URL("../../node_modules/@changesets/cli/bin.js", import.meta.url),
);
const { packageManager } = JSON.parse(
	fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

function git(repoRoot, ...args) {
	return execFileSync("git", args, {
		cwd: repoRoot,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();
}

function fixture(t) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "pen-release-"));
	t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
	const repoRoot = path.join(directory, "repo");
	const remote = path.join(directory, "remote.git");
	fs.mkdirSync(repoRoot);
	git(directory, "init", "--bare", remote);
	git(repoRoot, "init", "-b", "main");
	git(repoRoot, "config", "user.name", "Release test");
	git(repoRoot, "config", "user.email", "release@example.test");
	git(repoRoot, "config", "commit.gpgSign", "false");
	git(repoRoot, "config", "tag.gpgSign", "false");
	git(repoRoot, "remote", "add", "origin", remote);
	for (const name of ["core", "types", "private"]) {
		const packageRoot = path.join(repoRoot, "packages", name);
		fs.mkdirSync(packageRoot, { recursive: true });
		fs.writeFileSync(
			path.join(packageRoot, "package.json"),
			JSON.stringify({
				name: `@input/pen-${name}`,
				version: "0.3.0",
				...(name === "private" ? { private: true } : {}),
			}),
		);
	}
	git(repoRoot, "add", ".");
	git(repoRoot, "commit", "-m", "Previous train");
	git(repoRoot, "push", "origin", "main");
	return { repoRoot, remote };
}

function versionCommit(repoRoot) {
	for (const name of ["core", "types"]) {
		const file = path.join(repoRoot, "packages", name, "package.json");
		const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
		manifest.version = "0.4.0";
		fs.writeFileSync(file, JSON.stringify(manifest));
	}
	git(repoRoot, "add", ".");
	git(repoRoot, "commit", "-m", "Version Packages");
	git(repoRoot, "push", "origin", "main");
}

async function registry(t, versions) {
	const server = http.createServer((request, response) => {
		const key = decodeURIComponent(request.url.slice(1));
		const manifest = versions.get(key);
		response.writeHead(manifest ? 200 : 404, {
			"Content-Type": "application/json",
		});
		response.end(JSON.stringify(manifest ?? { error: "Not found" }));
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => new Promise((resolve) => server.close(resolve)));
	return `http://127.0.0.1:${server.address().port}`;
}

test("API7: only a commit that versions the train can publish", (t) => {
	const { repoRoot } = fixture(t);
	fs.writeFileSync(path.join(repoRoot, "note.md"), "Ordinary change");
	git(repoRoot, "add", ".");
	git(repoRoot, "commit", "-m", "Update notes");
	assert.equal(planRelease(repoRoot).publish, false);
	assert.equal(planRelease(repoRoot).hasChangesets, false);
	fs.mkdirSync(path.join(repoRoot, ".changeset"));
	fs.writeFileSync(path.join(repoRoot, ".changeset", "README.md"), "Guide");
	assert.equal(planRelease(repoRoot).hasChangesets, false);
	fs.writeFileSync(
		path.join(repoRoot, ".changeset", "pending.md"),
		'---\n"@input/pen-core": patch\n---\nChange\n',
	);
	assert.equal(planRelease(repoRoot).hasChangesets, true);
	versionCommit(repoRoot);
	const plan = planRelease(repoRoot);
	assert.equal(plan.publish, true);
	assert.equal(plan.hasChangesets, true);
	assert.equal(plan.version, "0.4.0");
	assert.equal(plan.commit, git(repoRoot, "rev-parse", "HEAD"));
	assert.deepEqual(plan.packages.map((pkg) => pkg.name).sort(), [
		"@input/pen-core",
		"@input/pen-types",
	]);
});

test("API7: older retries preserve latest by using a version-specific npm tag", async (t) => {
	const { repoRoot } = fixture(t);
	versionCommit(repoRoot);
	const versions = new Map([
		[
			"@input/pen-core/latest",
			{ name: "@input/pen-core", version: "0.3.0" },
		],
		[
			"@input/pen-types/latest",
			{ name: "@input/pen-types", version: "0.3.0" },
		],
	]);
	const url = await registry(t, versions);
	const plan = planRelease(repoRoot);
	assert.equal(await choosePublishTag(plan, url), "latest");
	versions.set("@input/pen-core/latest", {
		name: "@input/pen-core",
		version: "0.5.0",
	});
	assert.equal(await choosePublishTag(plan, url), "release-0.4.0");
	versions.clear();
	assert.equal(await choosePublishTag(plan, url), "latest");
});

test("API7: the workflow prepares version PRs only from the current main commit", (t) => {
	const { repoRoot } = fixture(t);
	const workflow = parse(
		fs.readFileSync(
			new URL("../../.github/workflows/release.yml", import.meta.url),
			"utf8",
		),
	);
	const step = workflow.jobs.release.steps.find(
		(entry) => entry.id === "prepare",
	);
	const output = path.join(repoRoot, "github-output");
	const originalCommit = git(repoRoot, "rev-parse", "HEAD");
	const run = () =>
		execFileSync("bash", ["-e", "-o", "pipefail", "-c", step.run], {
			cwd: repoRoot,
			env: {
				...process.env,
				GITHUB_SHA: originalCommit,
				GITHUB_OUTPUT: output,
			},
			stdio: ["ignore", "pipe", "pipe"],
		});
	run();
	assert.equal(fs.readFileSync(output, "utf8"), "current=true\n");
	versionCommit(repoRoot);
	fs.writeFileSync(output, "");
	run();
	assert.equal(fs.readFileSync(output, "utf8"), "current=false\n");
});

test("API7: train release notes merge package changelogs once per changeset", (t) => {
	const { repoRoot } = fixture(t);
	const changelogs = {
		core: [
			"# @input/pen-core",
			"",
			"## 0.4.10",
			"",
			"### Patch Changes",
			"",
			"- 9999999: Later train",
			"",
			"## 0.4.0",
			"",
			"### Patch Changes",
			"",
			"- 2222222: Fix paste",
			"",
			"  Details for paste.",
			"",
			"### Minor Changes",
			"",
			"- 1111111: Add tables",
			"",
			"## 0.3.0",
			"",
			"### Patch Changes",
			"",
			"- 0000000: Previous train",
		],
		types: [
			"# @input/pen-types",
			"",
			"## 0.4.0",
			"",
			"### Minor Changes",
			"",
			"- 1111111: Add tables",
			"",
			"### Patch Changes",
			"",
			"- Updated dependencies [1111111]",
			"  - @input/pen-core@0.4.0",
			"- @input/pen-core@0.4.0",
			"  - @input/pen-yjs@0.4.0",
		],
		private: [
			"# @input/pen-private",
			"",
			"## 0.4.0",
			"",
			"### Patch Changes",
			"",
			"- 3333333: Internal only",
		],
	};
	for (const [name, lines] of Object.entries(changelogs)) {
		fs.writeFileSync(
			path.join(repoRoot, "packages", name, "CHANGELOG.md"),
			`${lines.join("\n")}\n`,
		);
	}
	assert.equal(
		getReleaseNotes(repoRoot, "0.4.0"),
		[
			"## Minor Changes",
			"",
			"- 1111111: Add tables",
			"",
			"## Patch Changes",
			"",
			"- 2222222: Fix paste",
			"",
			"  Details for paste.",
			"",
			"Every public Pen package is on npm at `0.4.0`.",
			"",
		].join("\n"),
	);
	assert.match(
		getReleaseNotes(repoRoot, "0.5.0"),
		/^No changelog entries beyond dependency updates\./,
	);
});

test("API7: linked Changesets entries merge once into the train release notes", async (t) => {
	const { repoRoot } = fixture(t);
	// changelog-github asks GitHub's GraphQL API for each changeset commit's
	// pull request and author. GITHUB_GRAPHQL_URL points it at this stub, so
	// the test makes no network call and needs no real token.
	const requests = [];
	const server = http.createServer(async (request, response) => {
		const chunks = [];
		for await (const chunk of request) chunks.push(chunk);
		const { query } = JSON.parse(Buffer.concat(chunks).toString());
		requests.push({ authorization: request.headers.authorization, query });
		const commits = Object.fromEntries(
			[...query.matchAll(/commit__([0-9a-f]{40})/g)].map(([key, sha]) => [
				key,
				{
					commitUrl: `https://github.com/input-systems/pen/commit/${sha}`,
					associatedPullRequests: {
						nodes: [
							{
								number: 42,
								url: "https://github.com/input-systems/pen/pull/42",
								mergedAt: "2026-12-01T00:00:00Z",
								author: {
									login: "pen-author",
									url: "https://github.com/pen-author",
								},
							},
						],
					},
					author: { user: null },
				},
			]),
		);
		response.setHeader("Content-Type", "application/json");
		response.end(JSON.stringify({ data: { repo__0: commits } }));
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => new Promise((resolve) => server.close(resolve)));
	const [generator, options] = JSON.parse(
		fs.readFileSync(
			new URL("../../.changeset/config.json", import.meta.url),
			"utf8",
		),
	).changelog;
	fs.writeFileSync(
		path.join(repoRoot, "package.json"),
		JSON.stringify({ name: "release-fixture", private: true }),
	);
	fs.writeFileSync(
		path.join(repoRoot, "pnpm-workspace.yaml"),
		'packages:\n  - "packages/*"\n',
	);
	fs.mkdirSync(path.join(repoRoot, ".changeset"));
	fs.writeFileSync(
		path.join(repoRoot, ".changeset", "config.json"),
		JSON.stringify({
			// The fixture has no node_modules; load the repo's generator.
			changelog: [import.meta.resolve(generator), options],
			// The repo formats with Prettier, which drops the "  " that
			// changelog-github puts on blank continuation lines.
			format: false,
			fixed: [["@input/pen-core", "@input/pen-types"]],
			baseBranch: "main",
			ignore: ["@input/pen-private"],
			privatePackages: { version: false, tag: false },
		}),
	);
	const coreManifest = path.join(repoRoot, "packages/core/package.json");
	fs.writeFileSync(
		coreManifest,
		JSON.stringify({
			...JSON.parse(fs.readFileSync(coreManifest, "utf8")),
			dependencies: { "@input/pen-types": "workspace:^" },
		}),
	);
	fs.writeFileSync(
		path.join(repoRoot, ".changeset", "add-tables.md"),
		'---\n"@input/pen-core": minor\n"@input/pen-types": minor\n---\n\nAdd tables\n\nBreaking: yes — hosts register the table schema\n',
	);
	git(repoRoot, "add", ".");
	git(repoRoot, "commit", "-m", "Add tables");
	const sha = git(repoRoot, "rev-parse", "HEAD");
	await execFileAsync(process.execPath, [changesetsCli, "version"], {
		cwd: repoRoot,
		env: {
			...process.env,
			GITHUB_TOKEN: "test-token",
			GITHUB_GRAPHQL_URL: `http://127.0.0.1:${server.address().port}`,
			GITHUB_SERVER_URL: "https://github.com",
		},
		timeout: 60_000,
	});
	assert.ok(requests.length > 0);
	for (const request of requests) {
		assert.equal(request.authorization, "Token test-token");
		assert.match(
			request.query,
			/repository\(\s*owner: "input-systems",\s*name: "pen"\s*\)/,
		);
	}
	const entry = `- [#42](https://github.com/input-systems/pen/pull/42) [\`${sha.slice(0, 7)}\`](https://github.com/input-systems/pen/commit/${sha}) Thanks [@pen-author](https://github.com/pen-author)! - Add tables`;
	for (const name of ["core", "types"]) {
		const changelog = fs.readFileSync(
			path.join(repoRoot, "packages", name, "CHANGELOG.md"),
			"utf8",
		);
		assert.ok(changelog.includes(`${entry}\n`), changelog);
	}
	assert.equal(
		getReleaseNotes(repoRoot, "0.4.0"),
		[
			"## Minor Changes",
			"",
			entry,
			"  ",
			"  Breaking: yes — hosts register the table schema",
			"",
			"Every public Pen package is on npm at `0.4.0`.",
			"",
		].join("\n"),
	);
});

test("API7: mixed train versions fail before publishing", (t) => {
	const { repoRoot } = fixture(t);
	const file = path.join(repoRoot, "packages", "core", "package.json");
	const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
	manifest.version = "0.4.0";
	fs.writeFileSync(file, JSON.stringify(manifest));
	assert.throws(() => planRelease(repoRoot), /one train version/);
});

test("API7: an ordinary commit cannot push train tags", (t) => {
	const { repoRoot, remote } = fixture(t);
	fs.writeFileSync(path.join(repoRoot, "note.md"), "Ordinary change");
	git(repoRoot, "add", ".");
	git(repoRoot, "commit", "-m", "Update notes");
	assert.throws(() => pushReleaseTags(repoRoot), /original version commit/);
	assert.equal(git(remote, "tag", "--list"), "");
});

test("API7: retry completes all tags even when npm has nothing left to publish", (t) => {
	const { repoRoot, remote } = fixture(t);
	versionCommit(repoRoot);
	const expectedCommit = git(repoRoot, "rev-parse", "HEAD");
	git(
		repoRoot,
		"tag",
		"-a",
		"@input/pen-core@0.4.0",
		"-m",
		"Existing Changesets tag",
	);
	git(repoRoot, "push", "origin", "refs/tags/@input/pen-core@0.4.0");
	pushReleaseTags(repoRoot);
	const tags = ["@input/pen-core@0.4.0", "@input/pen-types@0.4.0", "v0.4.0"];
	assert.deepEqual(git(remote, "tag", "--list").split("\n"), tags);
	for (const tag of tags)
		assert.equal(
			git(remote, "rev-parse", `${tag}^{commit}`),
			expectedCommit,
		);
	const before = git(remote, "show-ref", "--tags");
	pushReleaseTags(repoRoot);
	assert.equal(git(remote, "show-ref", "--tags"), before);
});

test("API7: a conflicting release tag is never moved", (t) => {
	const { repoRoot, remote } = fixture(t);
	git(repoRoot, "tag", "-a", "v0.4.0", "-m", "Conflicting tag");
	git(repoRoot, "push", "origin", "refs/tags/v0.4.0");
	versionCommit(repoRoot);
	const before = git(remote, "show-ref", "--tags");
	assert.throws(
		() => pushReleaseTags(repoRoot),
		/v0\.4\.0.*different commit/,
	);
	assert.equal(git(remote, "show-ref", "--tags"), before);
});

for (const newerTrain of [false, true]) {
	test(`API7: real Changesets resumes a partial train${newerTrain ? " after a newer release" : ""}`, async (t) => {
		const { repoRoot, remote } = fixture(t);
		const documents = new Map();
		let rejectCore = true;
		const server = http.createServer(async (request, response) => {
			const key = decodeURIComponent(request.url.slice(1).split("?")[0]);
			response.setHeader("Content-Type", "application/json");
			if (request.method === "PUT") {
				if (key === "@input/pen-core" && rejectCore) {
					response.writeHead(403);
					response.end(
						JSON.stringify({
							error: "Simulated missing publish permission",
						}),
					);
					return;
				}
				const chunks = [];
				for await (const chunk of request) chunks.push(chunk);
				const uploaded = JSON.parse(Buffer.concat(chunks).toString());
				const previous = documents.get(key);
				documents.set(key, {
					...uploaded,
					versions: { ...previous?.versions, ...uploaded.versions },
					"dist-tags": {
						...previous?.["dist-tags"],
						...uploaded["dist-tags"],
					},
				});
				response.writeHead(201);
				response.end(JSON.stringify({ ok: true }));
				return;
			}
			const slash = key.indexOf("/", key.indexOf("/") + 1);
			const document = documents.get(
				slash === -1 ? key : key.slice(0, slash),
			);
			const requestedVersion = key.slice(slash + 1);
			const result =
				slash === -1
					? document
					: document?.versions[
							document["dist-tags"]?.[requestedVersion] ??
								requestedVersion
						];
			response.writeHead(result ? 200 : 404);
			response.end(JSON.stringify(result ?? { error: "Not found" }));
		});
		await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
		t.after(() => new Promise((resolve) => server.close(resolve)));
		const url = `http://127.0.0.1:${server.address().port}`;
		fs.writeFileSync(
			path.join(repoRoot, "package.json"),
			JSON.stringify({
				name: "release-fixture",
				private: true,
				packageManager,
			}),
		);
		fs.writeFileSync(
			path.join(repoRoot, "pnpm-workspace.yaml"),
			'packages:\n  - "packages/*"\n',
		);
		fs.writeFileSync(
			path.join(repoRoot, ".npmrc"),
			`registry=${url}\n//127.0.0.1:${server.address().port}/:_authToken=test-token\n`,
		);
		fs.mkdirSync(path.join(repoRoot, ".changeset"));
		fs.writeFileSync(
			path.join(repoRoot, ".changeset", "config.json"),
			JSON.stringify({
				fixed: [["@input/pen-core", "@input/pen-types"]],
				access: "public",
				baseBranch: "main",
				ignore: ["@input/pen-private"],
				privatePackages: { version: false, tag: false },
			}),
		);
		for (const name of ["core", "types"]) {
			const packageRoot = path.join(repoRoot, "packages", name);
			const file = path.join(packageRoot, "package.json");
			const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
			manifest.main = "index.js";
			manifest.publishConfig = { access: "public", registry: url };
			if (name === "core")
				manifest.dependencies = { "@input/pen-types": "workspace:^" };
			fs.writeFileSync(file, JSON.stringify(manifest));
			fs.writeFileSync(
				path.join(packageRoot, "index.js"),
				"module.exports = {};\n",
			);
		}
		git(repoRoot, "add", ".");
		git(repoRoot, "commit", "-m", "Set up local publishing fixture");
		versionCommit(repoRoot);
		await execFileAsync(
			"pnpm",
			["install", "--offline", "--ignore-scripts"],
			{
				cwd: repoRoot,
				timeout: 60_000,
			},
		);
		const publish = async () => {
			const npmTag = await choosePublishTag(planRelease(repoRoot), url);
			return execFileAsync(
				process.execPath,
				[changesetsCli, "publish", "--no-git-tag", "--tag", npmTag],
				{
					cwd: repoRoot,
					env: {
						...process.env,
						// pnpm scripts can export the public registry, overriding the
						// fixture's .npmrc during Changesets' version lookup.
						npm_config_registry: url,
						NPM_CONFIG_USERCONFIG: path.join(repoRoot, ".npmrc"),
						NPM_CONFIG_PROVENANCE: "false",
					},
					timeout: 60_000,
				},
			);
		};
		await assert.rejects(publish(), /Command failed/);
		assert.deepEqual([...documents.keys()], ["@input/pen-types"]);
		assert.equal(git(remote, "tag", "--list"), "");
		assert.equal(git(repoRoot, "tag", "--list"), "");
		if (newerTrain) {
			for (const name of ["@input/pen-core", "@input/pen-types"]) {
				const document = documents.get(name);
				documents.set(name, {
					name,
					versions: {
						...document?.versions,
						"0.5.0": { name, version: "0.5.0" },
					},
					"dist-tags": { latest: "0.5.0" },
				});
			}
		}
		rejectCore = false;
		await publish();
		pushReleaseTags(repoRoot);
		assert.deepEqual([...documents.keys()].sort(), [
			"@input/pen-core",
			"@input/pen-types",
		]);
		assert.equal(
			documents.get("@input/pen-core").versions["0.4.0"].dependencies[
				"@input/pen-types"
			],
			"^0.4.0",
		);
		for (const name of ["@input/pen-core", "@input/pen-types"]) {
			assert.equal(
				documents.get(name)["dist-tags"].latest,
				newerTrain ? "0.5.0" : "0.4.0",
			);
		}
		const before = git(remote, "show-ref", "--tags");
		await publish();
		pushReleaseTags(repoRoot);
		assert.equal(git(remote, "show-ref", "--tags"), before);
	});
}
