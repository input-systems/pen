import {
	applyMergeBlocks,
	createEditor,
	deleteBackward,
	getCommandRegistry,
	splitBlock,
} from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { toolsExtension } from "@input/pen-tools";
import type { Editor } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { afterEach, describe, expect, it } from "vitest";
import { acceptSuggestions, aiExtension, rejectSuggestions } from "../index";
import { deltaStreamExtension } from "../stream";
import { readAllSuggestions } from "../suggestions/persistent";

/**
 * A suggest-mode merge or cross-block delete stages the source block's text as
 * an insertion into the target block. A mention there that already carries a
 * pending suggestion keeps its attributes on the moved copy, but not that
 * suggestion: the copy belongs to the new proposal, or rejecting it would leave
 * the mention in both blocks (RS2, PR1). A split moves it into a block the
 * split creates, which rejecting removes whole, so there it keeps its own.
 */
describe("suggest mode moves a pending mention as part of the proposal", () => {
	let editor: Editor;
	afterEach(() => editor.destroy());

	const mention = { type: "mention", props: { id: "ada", label: "Ada" } };
	const moves = {
		merge: (targetBlockId: string) =>
			applyMergeBlocks(editor, {
				targetBlockId,
				sourceBlockId: "source",
			}),
		backspace: () => {
			editor.selectText("source", 0, 0);
			getCommandRegistry(editor)!.dispatch(
				deleteBackward,
				{ granularity: "grapheme" },
				{ origin: "user" },
			);
		},
		"cross-block delete": (targetBlockId: string) => {
			editor.selectTextRange(
				{ blockId: targetBlockId, offset: 2 },
				{ blockId: "source", offset: 2 },
			);
			editor.deleteSelection();
		},
	};
	const acceptedText = {
		merge: "OneTwo ",
		backspace: "OneTwo ",
		"cross-block delete": "Ono ",
	};
	const cases = (Object.keys(moves) as (keyof typeof moves)[]).flatMap(
		(move) => [
			{ move, action: "delete" as const, marks: { bold: true } },
			{ move, action: "insert" as const, marks: {} },
		],
	);

	async function openPendingMention(
		action: "insert" | "delete",
		marks: Record<string, unknown>,
	) {
		editor = createEditor({
			schema: defaultSchema,
			extensions: [
				undoExtension(),
				deltaStreamExtension(),
				toolsExtension(),
				aiExtension({ suggestMode: true, author: "tester" }),
			],
		});
		await editor.whenReady();
		const targetBlockId = editor.firstBlock()!.id;
		editor.apply(
			[
				{
					type: "splice-text",
					blockId: targetBlockId,
					from: 0,
					to: 0,
					insert: "One",
				},
				{
					type: "insert-block",
					blockId: "source",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
				{
					type: "splice-text",
					blockId: "source",
					from: 0,
					to: 0,
					insert: [
						"Two ",
						{ nodeType: mention.type, props: mention.props },
					],
				},
				{
					type: "format-text",
					blockId: "source",
					from: 4,
					to: 5,
					marks: {
						...marks,
						suggestion: {
							id: "pending",
							action,
							author: "reviewer",
							authorType: "user",
							createdAt: 1,
						},
					},
				},
			],
			{ origin: "system" },
		);
		return { targetBlockId, before: documentDeltas(editor) };
	}

	it.each(cases)(
		"RS2 / PR1: $move, then rejecting it, leaves the mention pending $action in its own block only",
		async ({ move, action, marks }) => {
			const { targetBlockId, before } = await openPendingMention(
				action,
				marks,
			);
			moves[move](targetBlockId);

			expect(
				editor
					.getBlock(targetBlockId)!
					.inlineDeltas()
					.find((delta) => typeof delta.insert !== "string"),
			).toEqual({
				insert: mention,
				attributes: {
					...marks,
					suggestion: expect.objectContaining({
						action: "insert",
						author: "tester",
					}),
				},
			});
			expect(
				rejectSuggestions(editor, proposalSuggestionIds(editor)),
			).toBe(true);
			expect(documentDeltas(editor)).toEqual(before);
		},
	);

	it.each(cases)(
		"RS2 / PR1: $move, then accepting it, leaves one live mention (pending $action)",
		async ({ move, action, marks }) => {
			const { targetBlockId } = await openPendingMention(action, marks);
			moves[move](targetBlockId);

			expect(
				acceptSuggestions(editor, proposalSuggestionIds(editor)),
			).toBe(true);
			expect(documentDeltas(editor)).toEqual([
				[
					{ insert: acceptedText[move] },
					Object.keys(marks).length > 0
						? { insert: mention, attributes: marks }
						: { insert: mention },
				],
			]);
		},
	);

	it("RS2: a split keeps the mention's pending suggestion in the block it proposes", async () => {
		await openPendingMention("delete", { bold: true });
		editor.selectText("source", 2, 2);
		getCommandRegistry(editor)!.dispatch(splitBlock, undefined, {
			origin: "user",
		});

		expect(acceptSuggestions(editor, proposalSuggestionIds(editor))).toBe(
			true,
		);
		expect(documentDeltas(editor)).toEqual([
			[{ insert: "One" }],
			[{ insert: "Tw" }],
			[
				{ insert: "o " },
				{
					insert: mention,
					attributes: {
						bold: true,
						suggestion: expect.objectContaining({ id: "pending" }),
					},
				},
			],
		]);
	});
});

function documentDeltas(editor: Editor) {
	return [...editor.documentState.allBlocks()].map((block) =>
		block.inlineDeltas(),
	);
}

function proposalSuggestionIds(editor: Editor): string[] {
	return [
		...new Set(
			readAllSuggestions(editor)
				.map((suggestion) => suggestion.id)
				.filter((id) => id !== "pending"),
		),
	];
}
