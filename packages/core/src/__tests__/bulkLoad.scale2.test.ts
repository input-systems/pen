import type {
	CommitEvent,
	DiagnosticEvent,
	DocumentOp,
	Editor,
	InlineSchema,
	OpOrigin,
} from "@input/pen-types";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import {
	createHeadlessEditor,
	defineBlock,
	mergeSchemas,
	SchemaRegistryImpl,
} from "../index";
import { createDefaultSchema } from "./fixtures/testSchema";

/**
 * A bulk load (an import, a paste of many blocks) is one apply of chained
 * root `insert-block` ops, each followed by a `splice-text` into the new
 * block and the `format-text` ranges of its marks. The pipeline writes that
 * shape in fewer CRDT items than op-by-op execution would (SCALE2, OPB2):
 * chained root inserts as one `blockOrder` insert, a splice into empty text
 * and the ordered ranges after it as attributed inserts, and no prop equal to
 * its schema default (normalization Rule 4 would delete it in the same
 * transaction). These tests pin that the stored document, the commit, and
 * the diagnostics are the ones op-by-op execution produces, and that every
 * other shape falls back to it.
 */

const italic: InlineSchema = {
	type: "italic",
	propSchema: {},
	kind: "mark",
	expand: "after",
	// Equal to bold's priority, so the stored key order of the two is what
	// decides how they nest.
	priority: 100,
	serialize: {},
};

const section = defineBlock("section", {
	content: "inline",
	isContainer: true,
});

const schema = mergeSchemas(
	createDefaultSchema(),
	new SchemaRegistryImpl({ blocks: [section], inlines: [italic] }),
);

function makeEditor(): Editor {
	return createHeadlessEditor({ schema });
}

function yDoc(editor: Editor): Y.Doc {
	return editor.internals.adapter.raw<Y.Doc>(editor.internals.crdtDoc);
}

function storedBlock(editor: Editor, blockId: string): Y.Map<unknown> {
	return yDoc(editor).getMap("blocks").get(blockId) as Y.Map<unknown>;
}

function storedText(editor: Editor, blockId: string): Y.Text {
	return storedBlock(editor, blockId).get("content") as Y.Text;
}

function rootOrder(editor: Editor): string[] {
	return yDoc(editor).getArray<string>("blockOrder").toArray();
}

/** Live CRDT items in a type's sequence: what an edit adds to the stored state. */
function liveItemCount(type: { _start: Y.Item | null }): number {
	let count = 0;
	for (let item = type._start; item; item = item.right) {
		if (!item.deleted) count += 1;
	}
	return count;
}

function applyRecorded(
	editor: Editor,
	ops: DocumentOp[],
	origin: OpOrigin = "import",
): { commits: CommitEvent[]; diagnostics: string[] } {
	const commits: CommitEvent[] = [];
	const diagnostics: string[] = [];
	const offCommit = editor.on("commit", (event) => commits.push(event));
	const offDiagnostic = editor.on("diagnostic", (event: DiagnosticEvent) =>
		diagnostics.push(event.code),
	);
	editor.apply(ops, { origin });
	offCommit();
	offDiagnostic();
	return { commits, diagnostics };
}

/** The same batch with every string splice written in the array form, which is executed op by op. */
function asArrayInserts(ops: readonly DocumentOp[]): DocumentOp[] {
	return ops.map((op) =>
		op.type === "splice-text" && typeof op.insert === "string"
			? { ...op, insert: [op.insert] }
			: op,
	);
}

function textBatch(
	text: string,
	formats: Array<[number, number, Record<string, unknown | null>]>,
): DocumentOp[] {
	return [
		{
			type: "insert-block",
			blockId: "imported",
			blockType: "paragraph",
			props: {},
			position: "last",
		},
		{
			type: "splice-text",
			blockId: "imported",
			from: 0,
			to: 0,
			insert: text,
		},
		...formats.map(
			([from, to, marks]): DocumentOp => ({
				type: "format-text",
				blockId: "imported",
				from,
				to,
				marks,
			}),
		),
	];
}

/** Applies `ops` and its array-insert form to two editors and returns both. */
function applyBoth(ops: DocumentOp[], before: DocumentOp[] = []) {
	const fused = makeEditor();
	const reference = makeEditor();
	if (before.length > 0) {
		fused.apply(before, { origin: "import" });
		reference.apply(asArrayInserts(before), { origin: "import" });
	}
	return {
		fused,
		reference,
		fusedRun: applyRecorded(fused, ops),
		referenceRun: applyRecorded(reference, asArrayInserts(ops)),
	};
}

function expectSameOutcome(result: ReturnType<typeof applyBoth>): void {
	const { fused, reference, fusedRun, referenceRun } = result;
	expect(storedText(fused, "imported").toDelta()).toEqual(
		storedText(reference, "imported").toDelta(),
	);
	expect(fused.getBlock("imported")?.inlineDeltas()).toEqual(
		reference.getBlock("imported")?.inlineDeltas(),
	);
	expect(fusedRun.diagnostics).toEqual(referenceRun.diagnostics);
	expect(fusedRun.commits).toHaveLength(1);
	expect(referenceRun.commits).toHaveLength(1);
	expect(fusedRun.commits[0]!.summary).toEqual(
		referenceRun.commits[0]!.summary,
	);
}

describe("a splice into new text and its marks are written together (OPB2, PR2)", () => {
	it("stores ordered, disjoint ranges as attributed inserts with the op-by-op content and commit", () => {
		const result = applyBoth(
			textBatch("plain bold both more bold tail", [
				[6, 10, { bold: true }],
				[11, 15, { bold: true, italic: true }],
				// Adjacent to an equal range: one run, as formatting would leave it.
				[16, 20, { bold: true }],
				[20, 25, { bold: true }],
			]),
		);
		expectSameOutcome(result);
		expect(storedText(result.fused, "imported").toDelta()).toEqual([
			{ insert: "plain " },
			{ insert: "bold", attributes: { bold: true } },
			{ insert: " " },
			{ insert: "both", attributes: { bold: true, italic: true } },
			{ insert: " " },
			{ insert: "more bold", attributes: { bold: true } },
			{ insert: " tail" },
		]);
		expect(liveItemCount(storedText(result.fused, "imported"))).toBeLessThan(
			liveItemCount(storedText(result.reference, "imported")),
		);
	});

	it("writes nothing for a range that removes a mark new text does not have", () => {
		const result = applyBoth(
			textBatch("nothing to remove", [[0, 7, { bold: null }]]),
		);
		expectSameOutcome(result);
		expect(storedText(result.fused, "imported").toDelta()).toEqual([
			{ insert: "nothing to remove" },
		]);
	});

	it("joins neighbouring ranges only when the CRDT would see their marks as equal", () => {
		// `link` and `comment` are not registered: the executors store marks as
		// sent, and normalization only strips false and null values.
		const result = applyBoth(
			textBatch("aaaabbbbccccddddeeee", [
				[0, 4, { link: { href: "https://example.com" } }],
				[4, 8, { link: { href: "https://example.com" } }],
				[8, 12, { comment: { ids: ["c1"] } }],
				[12, 16, { comment: { ids: ["c1"] } }],
				[16, 20, { bold: false }],
			]),
		);
		expectSameOutcome(result);
		expect(storedText(result.fused, "imported").toDelta()).toEqual([
			{
				insert: "aaaabbbb",
				attributes: { link: { href: "https://example.com" } },
			},
			// Equal only deeply: two runs, as formatting them one by one leaves.
			{ insert: "cccc", attributes: { comment: { ids: ["c1"] } } },
			{ insert: "dddd", attributes: { comment: { ids: ["c1"] } } },
			{ insert: "eeee" },
		]);
	});

	const fallbacks: Array<{
		name: string;
		ops: DocumentOp[];
		before?: DocumentOp[];
	}> = [
		{
			name: "overlapping ranges, whose stored mark order depends on the order they apply",
			ops: textBatch("overlapping ranges", [
				[0, 8, { italic: true }],
				[4, 12, { bold: true }],
			]),
		},
		{
			name: "ranges out of order",
			ops: textBatch("out of order", [
				[7, 12, { bold: true }],
				[0, 3, { italic: true }],
			]),
		},
		{
			name: "a range past the inserted text, which is clamped (PR1)",
			ops: textBatch("short", [[0, 50, { bold: true }]]),
		},
		{
			name: "a splice that carries its own marks",
			ops: textBatch("carried", [[0, 3, { italic: true }]]).map((op) =>
				op.type === "splice-text" ? { ...op, marks: { bold: true } } : op,
			),
		},
		{
			name: "a splice into text that is not empty, which inherits the marks before it",
			before: textBatch("bold", [[0, 4, { bold: true }]]),
			ops: [
				{
					type: "splice-text",
					blockId: "imported",
					from: 0,
					to: 0,
					insert: "lead ",
				},
				{
					type: "format-text",
					blockId: "imported",
					from: 0,
					to: 4,
					marks: { italic: true },
				},
			],
		},
	];

	for (const fallback of fallbacks) {
		it(`executes ${fallback.name} op by op`, () => {
			const result = applyBoth(fallback.ops, fallback.before);
			expectSameOutcome(result);
			expect(liveItemCount(storedText(result.fused, "imported"))).toBe(
				liveItemCount(storedText(result.reference, "imported")),
			);
		});
	}
});

describe("chained root inserts are written as one blockOrder insert (SCALE2)", () => {
	function chain(count: number): DocumentOp[] {
		const ops: DocumentOp[] = [];
		for (let index = 0; index < count; index += 1) {
			const blockId = `chained-${index}`;
			ops.push(
				{
					type: "insert-block",
					blockId,
					blockType: index % 3 === 0 ? "heading" : "paragraph",
					props: index % 3 === 0 ? { level: 2 } : {},
					position: index === 0 ? "last" : { after: `chained-${index - 1}` },
				},
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: `block ${index}`,
				},
				{
					type: "format-text",
					blockId,
					from: 0,
					to: 5,
					marks: { bold: true },
				},
			);
		}
		return ops;
	}

	it("stores one root-order item for a chain and the order op-by-op placement writes", () => {
		const batched = makeEditor();
		const reference = makeEditor();
		const ops = chain(50);
		const { commits, diagnostics } = applyRecorded(batched, ops);
		for (const op of ops) reference.apply([op], { origin: "import" });

		expect(diagnostics).toEqual([]);
		expect(rootOrder(batched).slice(1)).toEqual(
			ops.flatMap((op) => (op.type === "insert-block" ? [op.blockId] : [])),
		);
		expect(rootOrder(batched).slice(1)).toEqual(rootOrder(reference).slice(1));
		expect(batched.documentState.rootBlockIds().slice(1)).toEqual(
			rootOrder(reference).slice(1),
		);
		// The initial block, then the whole chain.
		expect(liveItemCount(yDoc(batched).getArray("blockOrder"))).toBe(2);
		expect(liveItemCount(yDoc(reference).getArray("blockOrder"))).toBe(51);
		expect(commits).toHaveLength(1);
		expect(commits[0]!.summary.affectedBlockIds).toEqual(
			expect.arrayContaining(rootOrder(reference).slice(1)),
		);
	});

	it("places every root position op by op would when chains break, interleave, and nest", () => {
		const ops: DocumentOp[] = [
			paragraph("a", "last"),
			paragraph("b", { after: "a" }),
			paragraph("c", "first"),
			paragraph("d", { after: "c" }),
			// Inside the pending run: flushes, then resolves against it.
			paragraph("e", { before: "b" }),
			{
				type: "insert-block",
				blockId: "s",
				blockType: "section",
				props: {},
				position: { after: "d" },
			},
			paragraph("child", { parent: "s", index: 0 }),
			paragraph("f", { after: "s" }),
			{
				type: "set-meta",
				blockId: "f",
				namespace: "import",
				data: { source: "fixture" },
			},
			{ type: "splice-text", blockId: "f", from: 0, to: 0, insert: "f" },
			paragraph("g", { after: "f" }),
			// Not the end of the run.
			paragraph("h", { after: "a" }),
			// A block no order lists: appended.
			paragraph("i", { after: "missing" }),
			paragraph("j", "last"),
			paragraph("k", { after: "j" }),
			{ type: "delete-block", blockId: "c" },
			paragraph("l", { after: "d" }),
			paragraph("m", { after: "l" }),
		];
		const batched = makeEditor();
		const reference = makeEditor();
		// Each editor starts with its own generated first block.
		const initialIds = new Map([
			[batched, batched.firstBlock()!.id],
			[reference, reference.firstBlock()!.id],
		]);
		const withInitial = (editor: Editor, ids: readonly string[]) =>
			ids.map((id) => (id === initialIds.get(editor) ? "<initial>" : id));
		const { diagnostics } = applyRecorded(batched, ops);
		const referenceDiagnostics: string[] = [];
		reference.on("diagnostic", (event) => referenceDiagnostics.push(event.code));
		for (const op of ops) reference.apply([op], { origin: "import" });

		expect(diagnostics).toEqual(referenceDiagnostics);
		expect(withInitial(batched, rootOrder(batched))).toEqual(
			withInitial(reference, rootOrder(reference)),
		);
		expect(withInitial(batched, batched.documentState.rootBlockIds())).toEqual(
			withInitial(reference, rootOrder(reference)),
		);
		expect(storedBlock(batched, "s").get("children")).toBeInstanceOf(Y.Array);
		expect(
			(storedBlock(batched, "s").get("children") as Y.Array<string>).toArray(),
		).toEqual(["child"]);
		expect(batched.getBlock("f")?.textContent()).toBe("f");
	});
});

describe("onBeforeApply skipOrigins (OPB1)", () => {
	it("skips the hook for a listed string origin and calls it for every other origin", () => {
		const editor = makeEditor();
		const seen: unknown[] = [];
		editor.onBeforeApply(
			(ops, options) => {
				seen.push(options.origin);
				return ops;
			},
			{ skipOrigins: ["import", "collaborator"] },
		);
		const firstId = editor.firstBlock()!.id;
		const splice = (insert: string): DocumentOp[] => [
			{ type: "splice-text", blockId: firstId, from: 0, to: 0, insert },
		];

		editor.apply(splice("a"), { origin: "import" });
		editor.apply(splice("b"), { origin: "collaborator" });
		editor.apply(splice("c"), { origin: "user" });
		// A structured origin is not matched by type: the hook still sees it.
		editor.apply(splice("d"), {
			origin: { type: "import", requestId: "request-1" },
		});

		expect(seen).toEqual([
			"user",
			{ type: "import", requestId: "request-1" },
		]);
		expect(editor.getBlock(firstId)?.textContent()).toBe("dcba");
	});

	it("still rewrites ops for the origins it does not skip", () => {
		const editor = makeEditor();
		const firstId = editor.firstBlock()!.id;
		editor.onBeforeApply(
			(ops) =>
				ops.map((op) =>
					op.type === "splice-text" && typeof op.insert === "string"
						? { ...op, insert: op.insert.toUpperCase() }
						: op,
				),
			{ priority: 100, skipOrigins: ["import"] },
		);

		editor.apply(
			[{ type: "splice-text", blockId: firstId, from: 0, to: 0, insert: "kept" }],
			{ origin: "import" },
		);
		editor.apply(
			[{ type: "splice-text", blockId: firstId, from: 4, to: 4, insert: " up" }],
			{ origin: "user" },
		);

		expect(editor.getBlock(firstId)?.textContent()).toBe("kept UP");
	});
});

function paragraph(
	blockId: string,
	position: Extract<DocumentOp, { type: "insert-block" }>["position"],
): DocumentOp {
	return {
		type: "insert-block",
		blockId,
		blockType: "paragraph",
		props: {},
		position,
	};
}
