import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { toolsExtension } from "@input/pen-tools";
import type { CommitEvent, Editor } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { afterEach, describe, expect, it } from "vitest";
import {
	resolveCommonSelectionMarks,
	resolveSelectionText,
	shouldReplaceEmptyMarkdownTarget,
} from "../helpers/selection";
import { aiExtension, getAIController } from "../index";
import { deltaStreamExtension } from "../stream";
import { scriptedModel } from "./extension.testUtils";

describe("N1 / N6 selection rewrites", () => {
	let editor: Editor;
	afterEach(() => editor.destroy());

	const mention = { nodeType: "mention", props: { id: "ada", label: "Ada" } };
	const markedMention = {
		insert: { type: "mention", props: mention.props },
		attributes: { bold: true },
	};

	async function openSelection(
		mutationPreference: "direct" | "suggestions",
		duringGeneration?: () => void,
	) {
		const model = scriptedModel("X");
		if (duringGeneration) {
			const stream = model.stream.bind(model);
			model.stream = async function* (options) {
				duringGeneration();
				yield* stream(options);
			};
		}
		editor = createEditor({
			schema: defaultSchema,
			extensions: [
				undoExtension(),
				deltaStreamExtension(),
				toolsExtension(),
				aiExtension({ model, mutationPreference }),
			],
		});
		await editor.whenReady();
		const blockId = editor.firstBlock()!.id;
		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: [mention, "AB"],
				},
				{
					type: "insert-block",
					blockId: "end",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
				{
					type: "splice-text",
					blockId: "end",
					from: 0,
					to: 0,
					insert: ["C", mention, "D"],
				},
				{
					type: "format-text",
					blockId: "end",
					from: 1,
					to: 2,
					marks: { bold: true },
				},
			],
			{ origin: "system" },
		);
		editor.selectTextRange(
			{ blockId: "end", offset: 1 },
			{ blockId, offset: 2 },
		);
		return blockId;
	}

	it("N6 slices before reading user marks or text and treats atoms as content", async () => {
		const blockId = await openSelection("direct");
		editor.apply([
			{
				type: "format-text",
				blockId,
				from: 1,
				to: 2,
				marks: { italic: true },
			},
		]);
		editor.selectText(blockId, 1, 2);
		const selection = editor.selection!;
		if (selection.type !== "text") throw new Error("Missing range");
		expect(resolveSelectionText(editor, selection)).toBe("A");
		expect(resolveCommonSelectionMarks(editor, selection)).toEqual({
			italic: true,
		});
		editor.apply([
			{ type: "splice-text", blockId, from: 1, to: 3, insert: "" },
		]);
		expect(shouldReplaceEmptyMarkdownTarget(editor.firstBlock())).toBe(
			false,
		);
	});

	async function rewrite() {
		const controller = getAIController(editor)!;
		const session = controller.startSession({
			surface: "inline-edit",
			target: "selection",
		});
		return controller.runSessionPrompt(session.id, "Make it better");
	}

	it.each(["direct", "suggestions"] as const)(
		"I13 / AN4 moves the %s rewrite past a concurrent prefix",
		async (mode) => {
			const blockId = await openSelection(mode, () => {
				editor.apply(
					[
						{
							type: "splice-text",
							blockId,
							from: 0,
							to: 0,
							insert: "K",
						},
					],
					{ origin: "collaborator" },
				);
			});
			const result = await rewrite();
			if (mode === "suggestions")
				getAIController(editor)!.acceptAllSuggestions();
			expect(result.mutationReceipt?.status).toBe(
				mode === "direct" ? "applied" : "staged_suggestions",
			);
			expect(editor.firstBlock()!.inlineDeltas()).toEqual([
				{ insert: "K" },
				{ insert: { type: "mention", props: mention.props } },
				{ insert: "AX" },
				markedMention,
				{ insert: "D" },
			]);
		},
	);

	it("I13 refuses a rewrite after another author changes selected content", async () => {
		const blockId = await openSelection("direct", () => {
			editor.apply(
				[
					{
						type: "splice-text",
						blockId,
						from: 2,
						to: 3,
						insert: "new",
					},
				],
				{ origin: "collaborator" },
			);
		});
		const generation = await rewrite();
		expect(generation.mutationReceipt?.status).toBe("invalid");
		expect(editor.firstBlock()?.textContent()).toBe("Anew");
		expect(editor.blockCount()).toBe(2);
	});

	it.each(["direct", "suggestions"] as const)(
		"I1 reports blocked %s writes and leaves the selection alone",
		async (mode) => {
			await openSelection(mode);
			const selection = editor.selection;
			editor.onBeforeApply(() => []);
			const generation = await rewrite();
			expect(generation.mutationReceipt?.status).toBe("invalid");
			expect(generation.debug?.commit?.succeeded).toBe(false);
			expect(editor.selection).toEqual(selection);
			expect(editor.blockCount()).toBe(2);
		},
	);

	it.each(["direct", "suggestions"] as const)(
		"I1 reports blocked %s whole-block rewrites",
		async (mode) => {
			const blockId = await openSelection(mode);
			editor.selectTextRange(
				{ blockId, offset: 0 },
				{ blockId: "end", offset: 3 },
			);
			editor.onBeforeApply(() => []);
			const generation = await rewrite();
			expect(generation.mutationReceipt?.status).toBe("invalid");
			expect(generation.debug?.commit?.succeeded).toBe(false);
			expect(editor.blockCount()).toBe(2);
		},
	);

	it("I1 refuses to report an unapplied streaming suggestion as a commit", async () => {
		const blockId = await openSelection("suggestions");
		editor.selectText(blockId, 1, 2);
		editor.onBeforeApply(() => []);
		const generation = await rewrite();
		expect(generation.mutationReceipt?.status).toBe("invalid");
		expect(generation.debug?.commit?.succeeded).toBe(false);
		expect(editor.firstBlock()?.textContent()).toBe("AB");
	});

	it("I13 leaves a concurrent edit inside a streaming suggestion alone before the first delta", async () => {
		const blockId = await openSelection("suggestions", () => {
			editor.apply(
				[{ type: "splice-text", blockId, from: 1, to: 2, insert: "Q" }],
				{ origin: "collaborator" },
			);
		});
		editor.selectText(blockId, 1, 2);
		const generation = await rewrite();
		expect(generation.mutationReceipt?.status).toBe("invalid");
		expect(editor.firstBlock()?.textContent({ resolved: true })).toBe("QB");
		expect(getAIController(editor)!.getSuggestions()).toHaveLength(0);
	});

	it.each([1, 2])(
		"AN2 leaves typing at edge %s outside a new suggestion",
		async (offset) => {
			const blockId = await openSelection("suggestions", () => {
				editor.apply(
					[
						{
							type: "splice-text",
							blockId,
							from: offset,
							to: offset,
							insert: "K",
						},
					],
					{ origin: "collaborator" },
				);
			});
			editor.selectText(blockId, 1, 2);
			const generation = await rewrite();
			expect(generation.mutationReceipt?.status).toBe(
				"staged_suggestions",
			);
			getAIController(editor)!.acceptAllSuggestions();
			expect(editor.firstBlock()?.textContent()).toBe(
				offset === 1 ? "KXB" : "XKB",
			);
		},
	);

	it("RS2 refuses to move an unreviewed mention into a second proposal", async () => {
		await openSelection("suggestions");
		const suggestion = {
			id: "old",
			action: "insert",
			author: "owner",
			authorType: "user",
			createdAt: 123,
		};
		editor.apply(
			[
				{
					type: "format-text",
					blockId: "end",
					from: 1,
					to: 2,
					marks: { suggestion },
				},
			],
			{ origin: "system" },
		);
		const before = [...editor.documentState.allBlocks()].map((block) =>
			block.inlineDeltas(),
		);
		const generation = await rewrite();
		expect(generation.mutationReceipt?.status).toBe("invalid");
		expect(
			[...editor.documentState.allBlocks()].map((block) =>
				block.inlineDeltas(),
			),
		).toEqual(before);
	});

	it("EC11 uses direct mode for a whole-block selection", async () => {
		const blockId = await openSelection("direct");
		editor.selectTextRange(
			{ blockId: "end", offset: 3 },
			{ blockId, offset: 0 },
		);
		const generation = await rewrite();
		expect(generation.mutationMode).toBe("direct-stream");
		expect(generation.mutationReceipt?.status).toBe("applied");
		expect(getAIController(editor)!.getSuggestions()).toHaveLength(0);
		expect(
			[...editor.documentState.allBlocks()].map((block) =>
				block.textContent(),
			),
		).toEqual(["X"]);
	});

	it.each(["direct", "accept", "reject"])(
		"N1 / I1 keeps unselected mentions and their attributes on %s",
		async (action) => {
			const blockId = await openSelection(
				action === "direct" ? "direct" : "suggestions",
			);
			const before = [...editor.documentState.allBlocks()].map((block) =>
				block.inlineDeltas(),
			);
			const controller = getAIController(editor)!;
			const session = controller.startSession({
				surface: "inline-edit",
				target: "selection",
			});
			const commits: CommitEvent[] = [];
			editor.on("commit", (event) => commits.push(event));
			const generation = await controller.runSessionPrompt(
				session.id,
				"Make it better",
			);
			if (action === "direct") {
				expect(generation.mutationMode).toBe("direct-stream");
				expect(commits).toHaveLength(1);
				expect(commits[0]?.origin).toMatchObject({
					type: "ai",
					groupId: generation.undoGroupId,
				});
				expect(commits[0]!.summary.structural).toMatchObject([
					{
						type: "blocks-merged",
						targetBlockId: blockId,
						sourceBlockId: "end",
						joinOffset: 3,
					},
				]);
				expect(editor.selection).toMatchObject({
					focus: { blockId, offset: 3 },
				});
			} else {
				expect(controller.getSuggestions().length).toBeGreaterThan(0);
				if (action === "reject") {
					controller.rejectAllSuggestions();
					expect(
						[...editor.documentState.allBlocks()].map((block) =>
							block.inlineDeltas(),
						),
					).toEqual(before);
					return;
				}
				controller.acceptAllSuggestions();
				expect(controller.getSuggestions()).toHaveLength(0);
			}
			expect(editor.blockCount()).toBe(1);
			expect(editor.firstBlock()!.inlineDeltas()).toEqual([
				{ insert: { type: "mention", props: mention.props } },
				{ insert: "AX" },
				markedMention,
				{ insert: "D" },
			]);
			if (action === "direct") {
				editor.undoManager.undo();
				expect(
					[...editor.documentState.allBlocks()].map((block) =>
						block.inlineDeltas(),
					),
				).toEqual(before);
			}
		},
	);
});
