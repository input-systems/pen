import type { DiagnosticEvent, Editor, FacetProvider } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import { yjsAdapter } from "@input/pen-yjs";
import { FacetRegistryImpl } from "../facets/registry";
import {
	createDocumentSession,
	createHeadlessEditor,
	defineExtension,
	defineFacet,
} from "../index";
import { defaultSchema } from "./fixtures/testSchema";

function editorWithFacets(facets: FacetProvider[]): Editor {
	return createHeadlessEditor({
		schema: defaultSchema,
		extensions: [defineExtension({ name: "probe", facets })],
	});
}

function typeCharacter(editor: Editor): void {
	editor.apply(
		[
			{
				type: "splice-text",
				blockId: editor.firstBlock()!.id,
				from: 0,
				to: 0,
				insert: "x",
			},
		],
		{ origin: "user" },
	);
}

describe("facet bindings", () => {
	it("R1 / R4 restores default precedence and identity after overlapping mounts", () => {
		const facet = defineFacet<readonly string[], readonly string[]>({
			name: "test.bindings.priority",
			combine: (inputs) => inputs.flat(),
		});
		const registry = new FacetRegistryImpl({
			providers: [
				facet.of(["fallback"], "low"),
				facet.of(["host", "plugin"]),
			],
		});
		registry.markReady();
		const base = registry.read(facet);
		expect(registry.defaultIndex(facet.name, base)).toBe(2);
		const releaseFirst = registry.bind(facet, (values) => [
			...values,
			"one",
		]);
		const releaseSecond = registry.bind(facet, (values) => [
			...values,
			"two",
		]);
		const mounted = registry.read(facet);
		expect(mounted).toEqual(["host", "plugin", "fallback", "one", "two"]);
		expect(registry.read(facet)).toBe(mounted);
		releaseFirst();
		expect(registry.read(facet)).toEqual([
			"host",
			"plugin",
			"fallback",
			"two",
		]);
		releaseSecond();
		expect(registry.read(facet)).toBe(base);
		expect(registry.defaultIndex(facet.name, base)).toBe(2);
	});
});

describe("computed facets on a headless editor", () => {
	it("R3 OB6: activation sees the seeded and replacement documents without synthetic commits", async () => {
		const count = defineFacet<number, number>({
			name: "test.lifecycle.count",
			combine: ([value]) => value,
		});
		const activations: number[] = [];
		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [
				defineExtension({
					name: "block-count",
					facets: [
						count.compute(
							["document"],
							(current) => current.documentState.blockCount,
						),
					],
					async activateClient({ editor }) {
						activations.push(editor.facet(count));
					},
				}),
			],
		});
		const replacement = createHeadlessEditor({ schema: defaultSchema });
		replacement.apply(
			[
				{
					type: "insert-block",
					blockId: "second",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
			],
			{ origin: "user" },
		);
		const commits: number[] = [];
		editor.on("commit", (event) => commits.push(event.commitId));
		editor.loadDocument(replacement.internals.crdtDoc);
		await editor.whenReady();

		expect(activations).toEqual([1, 2]);
		expect(editor.facet(count)).toBe(2);
		expect(editor.lastChangeSummary).toBeNull();
		expect(commits).toEqual([]);
		typeCharacter(editor);
		expect(commits).toEqual([1]);
		await editor.destroy();
		await replacement.destroy();
	});

	it.each(["preset", "facet"])(
		"R3 a failed %s does not hold a shared session open",
		async (failure) => {
			const session = createDocumentSession({
				adapter: yjsAdapter(),
				destroyWhenIdle: true,
			});
			const editor = createHeadlessEditor({
				schema: defaultSchema,
				documentSession: session,
			});
			const fail = (): never => {
				throw new Error("bad config");
			};
			const facet = defineFacet<number, number>({
				name: "test.bad",
				combine: fail,
			});
			expect(() =>
				createHeadlessEditor({
					documentSession: session,
					schema: defaultSchema,
					preset:
						failure === "preset" ? { resolve: fail } : undefined,
					extensions: [
						defineExtension({ name: "bad", facets: [facet.of(1)] }),
					],
				}),
			).toThrow("bad config");
			await editor.destroy();
			expect(session.listScopes()).toHaveLength(0);
		},
	);

	it("R3: initial computation fails fast when there is no previous value", () => {
		const invalid = defineFacet<number, number>({
			name: "test.lifecycle.invalid",
			combine: ([value]) => value,
		});
		expect(() =>
			editorWithFacets([
				invalid.compute(["document"], () => {
					throw new Error("invalid configuration");
				}),
			]),
		).toThrow("invalid configuration");
	});

	it("R3 R4: a failed dependent recovers on a selection change even when its upstream value is stable", async () => {
		const selected = defineFacet<boolean, boolean>({
			name: "test.lifecycle.selected",
			combine: ([value]) => value,
		});
		const details = defineFacet<number>({
			name: "test.lifecycle.details",
			combine: (values) => values,
		});
		let failing = false;
		let calls = 0;
		const editor = editorWithFacets([
			selected.compute(
				["selection"],
				(current) => current.selection !== null,
			),
			details.compute(["selection"], ({ selection }) =>
				selection?.type === "text" ? selection.focus.offset : -1,
			),
			details.compute([selected], (current) => {
				calls++;
				if (failing) throw new Error("transient failure");
				return Number(current.facet(selected));
			}),
		]);
		typeCharacter(editor);
		const blockId = editor.firstBlock()!.id;
		const original = editor.facet(details);
		const diagnostics: DiagnosticEvent[] = [];
		editor.on("diagnostic", (event) => diagnostics.push(event));

		failing = true;
		editor.selectText(blockId, 0, 0);
		expect(editor.facet(selected)).toBe(true);
		expect(editor.facet(details)).toBe(original);
		expect(diagnostics).toMatchObject([
			{ code: "PEN_EXT_007", facet: details.name, extension: "probe" },
		]);

		failing = false;
		editor.selectText(blockId, 1, 1);
		expect(editor.facet(details)).toEqual([1, 1]);
		editor.selectText(blockId, 0, 1);
		expect(calls).toBe(3);
		await editor.destroy();
	});

	it.each(["compute", "compareInput", "combine", "compareOutput"])(
		"I1 R3 R4: %s failure preserves the previous result, delivers the commit and recovers",
		async (callback) => {
			const error = new Error(callback);
			let failing = false;
			function failAt(step: string) {
				if (failing && step === callback) throw error;
			}
			const filled = defineFacet<boolean, { filled: boolean }>({
				name: `test.lifecycle.filled.${callback}`,
				combine: ([value]) => {
					failAt("combine");
					return { filled: value };
				},
				compareInput: (a, b) => {
					failAt("compareInput");
					return a === b;
				},
				compareOutput: (a, b) => {
					failAt("compareOutput");
					return a.filled === b.filled;
				},
			});
			const derived = defineFacet<boolean, boolean>({
				name: `test.lifecycle.derived.${callback}`,
				combine: ([value]) => value,
			});
			const length = defineFacet<number, number>({
				name: `test.lifecycle.length.${callback}`,
				combine: ([value]) => value,
			});
			const editor = editorWithFacets([
				filled.compute(["document"], (current) => {
					failAt("compute");
					return (current.firstBlock()?.length() ?? 0) > 0;
				}),
				derived.compute(
					[filled],
					(current) => current.facet(filled).filled,
				),
				length.compute(
					["document"],
					(current) => current.firstBlock()?.length() ?? 0,
				),
			]);
			const initial = editor.facet(filled);
			const diagnostics: DiagnosticEvent[] = [];
			const boundaries: string[] = [];
			const commits: Array<[number, boolean, number]> = [];
			editor.on("diagnostic", (event) => diagnostics.push(event));
			editor.internals.onApplyBoundary((event) =>
				boundaries.push(event.phase),
			);
			editor.on("commit", (event) => {
				commits.push([
					event.commitId,
					editor.facet(derived),
					editor.facet(length),
				]);
			});

			failing = true;
			typeCharacter(editor);
			expect(editor.firstBlock()!.textContent()).toBe("x");
			expect(editor.facet(filled)).toBe(initial);
			expect(commits).toEqual([[1, false, 1]]);
			expect(boundaries).toEqual(["before", "after"]);
			expect(diagnostics).toMatchObject([
				{
					code: "PEN_EXT_007",
					source: "extension",
					facet: filled.name,
					error,
				},
			]);

			// The attempted input is still true. A failed combine must not cache it.
			failing = false;
			typeCharacter(editor);
			expect(commits).toEqual([
				[1, false, 1],
				[2, true, 2],
			]);
			expect(diagnostics).toHaveLength(1);
			await editor.destroy();
		},
	);
});
