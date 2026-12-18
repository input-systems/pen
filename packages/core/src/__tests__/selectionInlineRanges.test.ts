import type { CommitEvent, Editor, InlineInsert } from "@input/pen-types";
import { afterEach, describe, expect, it } from "vitest";
import {
	deleteBackward,
	deriveContentMoves,
	DocumentRangeImpl,
	getCommandRegistry,
	insertText,
	renderSelectionTargetText,
	repairAnchor,
	selectionToRange,
} from "../index";
import { createEditor } from "./editorCore.testHelpers";

const ada = { nodeType: "mention", props: { id: "ada", label: "Ada" } };
const mention = { type: "mention", props: ada.props };

// Every atom placement (including none) paired with every legal caret.
function rowCuts(text: string, label: string) {
	const atom = { nodeType: "mention", props: { id: label, label } };
	const rows: InlineInsert[][] = [[...text]];
	for (let i = 0; i <= text.length; i++) {
		rows.push([...text.slice(0, i), atom, ...text.slice(i)]);
	}
	return rows.flatMap((row) =>
		Array.from({ length: row.length + 1 }, (_, offset) => ({
			row,
			offset,
		})),
	);
}

function* directedRanges() {
	const left = rowCuts("AB", "Ada");
	const right = rowCuts("CD", "Lin");
	for (const a of left) {
		for (const b of right) {
			yield { a, b, reverse: false };
			yield { a, b, reverse: true };
		}
	}
}

describe("N1 / D6 — logical text ranges", () => {
	let editor: Editor;
	afterEach(() => editor.destroy());

	function openRange(backwards = false) {
		editor = createEditor();
		const id = editor.firstBlock()!.id;
		editor.apply(
			[
				{
					type: "splice-text",
					blockId: id,
					from: 0,
					to: 0,
					insert: [ada, "AB"],
				},
				{
					type: "insert-block",
					blockId: "tail",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
				{
					type: "splice-text",
					blockId: "tail",
					from: 0,
					to: 0,
					insert: ["C", ada, "DEF"],
				},
				{
					type: "format-text",
					blockId: "tail",
					from: 1,
					to: 3,
					marks: { bold: true },
				},
			],
			{ origin: "user" },
		);
		const start = { blockId: id, offset: 2 };
		const end = { blockId: "tail", offset: 1 };
		if (backwards) editor.selectTextRange(end, start);
		else editor.selectTextRange(start, end);
		return id;
	}

	it("SCALE2: a range over documentState keeps its original order across commits", () => {
		const id = openRange(true);
		const selection = editor.getSelection();
		if (selection?.type !== "text") throw new Error("Missing range");
		const range = selectionToRange(editor.documentState, selection);
		const forward = new DocumentRangeImpl(
			selection.focus,
			selection.anchor,
			editor.documentState,
		);
		expect(forward.isMultiBlock).toBe(true);
		expect(forward.equals(range)).toBe(true);
		expect(forward.overlaps(range)).toBe(true);
		expect(forward.toTextSelection()).toMatchObject({
			anchor: range.start,
			focus: range.end,
		});
		expect(range.start).toEqual({ blockId: id, offset: 2 });
		expect(range.end).toEqual({ blockId: "tail", offset: 1 });
		editor.deleteSelection();
		expect(range.blockRange).toEqual([id, "tail"]);
		const stale = selectionToRange(editor.documentState, selection);
		expect(stale.blockRange).toEqual([]);
		expect(forward.overlaps(stale)).toBe(false);
		expect(stale.overlaps(forward)).toBe(false);
		expect(range.contains({ blockId: "tail", offset: 0 })).toBe(true);
	});

	it("N1 slices before projecting to plain text, in either direction", () => {
		const id = openRange(true);
		expect(editor.getSelectedText()).toBe("B\nC");
		expect(
			renderSelectionTargetText(editor, {
				kind: "selection",
				blockId: id,
				anchor: { blockId: "tail", offset: 1 },
				focus: { blockId: id, offset: 2 },
				sourceText: "stale",
			}),
		).toBe("B\nC");
		editor.selectText(id, 1, 2);
		expect(editor.getSelectedText()).toBe("A");
		editor.selectText("tail", 3, 0);
		expect(editor.getSelectedText()).toBe("CD");
		editor.selectText("tail", 1, 2);
		expect(editor.getSelectedText()).toBe("");
	});

	it.each([
		{ action: "replace", backwards: true, inserted: "XY" },
		{ action: "insertText", backwards: false, inserted: "XY" },
		{ action: "delete", backwards: false, inserted: "" },
		{ action: "deleteBackward", backwards: true, inserted: "" },
	])(
		"N1 / AN14 / OB1 preserves the untouched suffix, marks and anchors via $action",
		({ action, backwards, inserted }) => {
			const id = openRange(backwards);
			const anchor = editor.anchors.create(
				{ blockId: "tail", offset: 3 },
				1,
			)!;
			const commits: CommitEvent[] = [];
			editor.on("commit", (event) => commits.push(event));
			const origin = { type: "ai", requestId: "rewrite" };
			const registry = getCommandRegistry(editor)!;
			if (action === "replace") editor.replaceSelection("XY", { origin });
			if (action === "insertText")
				registry.dispatch(insertText, { text: "XY" });
			if (action === "delete") editor.deleteSelection({ origin });
			if (action === "deleteBackward")
				registry.dispatch(deleteBackward, { granularity: "grapheme" });

			const join = 2 + inserted.length;
			expect(editor.blockCount()).toBe(1);
			expect(editor.firstBlock()!.inlineDeltas()).toEqual([
				{ insert: mention },
				{ insert: "A" + inserted },
				{ insert: mention, attributes: { bold: true } },
				{ insert: "D", attributes: { bold: true } },
				{ insert: "EF" },
			]);
			const caret = { blockId: id, offset: join };
			expect(editor.selection).toMatchObject({
				anchor: caret,
				focus: caret,
			});
			expect(commits).toHaveLength(1);
			const [event] = commits;
			if (action === "replace" || action === "delete") {
				expect(event!.origin).toMatchObject(origin);
			}
			expect(event!.summary.structural).toMatchObject([
				{
					type: "blocks-merged",
					sourceBlockId: "tail",
					targetBlockId: id,
					joinOffset: join,
				},
			]);
			const moves = deriveContentMoves(
				event!.summary,
				event!.origin.intent,
			);
			const repaired = repairAnchor(editor, anchor, moves);
			expect(editor.anchors.resolve(repaired)).toMatchObject({
				blockId: id,
				offset: join + 2,
			});
		},
	);

	it.each(["replaceSelection", "insertText"])(
		"N1 / D6 %s preserves both sides of all 450 directed ranges",
		(action) => {
			editor = createEditor();
			const first = editor.firstBlock()!;
			const registry = getCommandRegistry(editor)!;
			let cases = 0;
			for (const { a, b, reverse } of directedRanges()) {
				const expected = [
					...a.row.slice(0, a.offset),
					"X",
					...b.row.slice(b.offset),
				];
				editor.apply(
					[
						{
							type: "splice-text",
							blockId: first.id,
							from: 0,
							to: first.length(),
							insert: a.row,
						},
						{
							type: "insert-block",
							blockId: "tail",
							blockType: "paragraph",
							props: {},
							position: "last",
						},
						{
							type: "splice-text",
							blockId: "tail",
							from: 0,
							to: 0,
							insert: b.row,
						},
					],
					{ origin: "system" },
				);
				const from = { blockId: first.id, offset: a.offset };
				const to = { blockId: "tail", offset: b.offset };
				editor.selectTextRange(
					reverse ? to : from,
					reverse ? from : to,
				);
				if (action === "replaceSelection") editor.replaceSelection("X");
				else registry.dispatch(insertText, { text: "X" });

				const units = first
					.inlineDeltas()
					.flatMap<InlineInsert>(({ insert }) =>
						typeof insert === "string"
							? [...insert]
							: [
									{
										nodeType: insert.type,
										props: insert.props ?? {},
									},
								],
					);
				expect(units, JSON.stringify({ a, b, reverse })).toEqual(
					expected,
				);
				expect(editor.blockCount()).toBe(1);
				expect(editor.selection).toMatchObject({
					focus: { blockId: first.id, offset: a.offset + 1 },
				});
				cases++;
			}
			expect(cases).toBe(450);
		},
	);

	it("OB1 omits a merge when a hook keeps the source", () => {
		openRange();
		editor.onBeforeApply((ops) =>
			ops.filter((op) => op.type !== "delete-block"),
		);
		editor.replaceSelection("XY");
		expect(editor.getBlock("tail")).not.toBeNull();
		expect(editor.lastChangeSummary?.structural).not.toContainEqual(
			expect.objectContaining({ type: "blocks-merged" }),
		);
	});

	it("I1 leaves the selection alone when a hook declines the replacement", () => {
		openRange();
		const selection = editor.selection;
		editor.onBeforeApply(() => []);
		editor.replaceSelection("XY");
		expect(editor.selection).toEqual(selection);
	});

	it("API10 refuses blocks over a text selection before deleting content", () => {
		const id = openRange();
		editor.selectText(id, 1, 2);
		const selection = editor.selection;
		const before = editor.lastChangeSummary;
		const diagnostics: string[] = [];
		editor.on("diagnostic", (event) => diagnostics.push(event.code));
		editor.replaceSelection([
			{ id: "new", type: "paragraph", props: {}, content: "X" },
		]);
		expect(editor.firstBlock()!.textContent()).toBe("AB");
		expect(editor.lastChangeSummary).toBe(before);
		expect(editor.selection).toEqual(selection);
		expect(diagnostics).toContain("selection-unsupported-content");
	});
});
