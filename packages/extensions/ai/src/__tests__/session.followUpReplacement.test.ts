import { describe, expect, it } from "vitest";
import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { toolsExtension } from "@input/pen-tools";
import type { Editor, ModelAdapter } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { aiExtension, getAIController } from "../index";
import { deltaStreamExtension } from "../stream";

/**
 * A bottom-chat follow-up replaces the blocks the previous turn generated.
 * That turn's receipt also names the blocks it deleted, so once it is
 * accepted those ids are gone: the follow-up replaces what is still there,
 * while a block removed during the follow-up still stops the replacement.
 */

const PLANETS_TABLE = "| Planet | Size |\n| --- | --- |\n| Mars | small |\n";
const MOONS_TABLE = "| Planet | Moons |\n| --- | --- |\n| Mars | 2 |\n";
const RANGE_CHANGED =
	"The block range changed before the replacement was ready.";

function repliesModel(
	replies: readonly string[],
	beforeReply?: (call: number) => void,
): ModelAdapter {
	let calls = 0;
	return {
		async *stream() {
			const call = calls++;
			beforeReply?.(call);
			yield {
				type: "text-delta" as const,
				delta: replies[Math.min(call, replies.length - 1)]!,
			};
			yield { type: "done" as const };
		},
	};
}

function createSuggestEditor(model: ModelAdapter): Editor {
	return createEditor({
		schema: defaultSchema,
		extensions: [
			undoExtension(),
			deltaStreamExtension(),
			toolsExtension(),
			aiExtension({ model, suggestMode: true }),
		],
	});
}

function seedParagraphs(editor: Editor, texts: readonly string[]): void {
	const first = editor.firstBlock()!.id;
	editor.apply(
		texts.flatMap((text, index) => {
			const blockId = index === 0 ? first : `seed-${index}`;
			return [
				...(index === 0
					? []
					: [
							{
								type: "insert-block" as const,
								blockId,
								blockType: "paragraph",
								props: {},
								position: "last" as const,
							},
						]),
				{
					type: "splice-text" as const,
					blockId,
					from: 0,
					to: 0,
					insert: text,
				},
			];
		}),
		{ origin: "system" },
	);
}

async function acceptFirstTurn(editor: Editor, prompt: string) {
	const controller = getAIController(editor)!;
	const session = controller.startSession({
		surface: "bottom-chat",
		target: "document",
	});
	const first = await controller.runSessionPrompt(session.id, prompt);
	expect(first.mutationReceipt?.status).toBe("staged_suggestions");
	const turn = controller.getActiveSession()!.turns.at(-1)!;
	expect(controller.acceptSessionTurn(session.id, turn.id)).toBe(true);
	const accepted = controller
		.getState()
		.sessions.find((item) => item.id === session.id)!
		.turns.find((item) => item.id === turn.id)!;
	const live = accepted.generatedBlockIds.filter((id) => editor.getBlock(id));
	// The receipt names a block the turn deleted, so one id is gone.
	expect(live.length).toBeGreaterThan(0);
	expect(live.length).toBeLessThan(accepted.generatedBlockIds.length);
	return { controller, sessionId: session.id, live };
}

function suggestionActions(editor: Editor, blockIds: readonly string[]) {
	return blockIds.map(
		(blockId) =>
			(
				editor.getBlock(blockId)?.meta("suggestion") as {
					action?: string;
				} | null
			)?.action ?? null,
	);
}

describe("bottom-chat follow-up replaces the previous turn's live blocks", () => {
	it("restages over an accepted turn that replaced the empty placeholder", async () => {
		const editor = createSuggestEditor(
			repliesModel([PLANETS_TABLE, MOONS_TABLE]),
		);
		const { controller, sessionId, live } = await acceptFirstTurn(
			editor,
			"make a table of planets",
		);

		const followUp = await controller.runSessionPrompt(
			sessionId,
			"make it a table",
		);

		expect(followUp.mutationReceipt?.status).toBe("staged_suggestions");
		expect(followUp.mutationReceipt?.issues).toEqual([]);
		expect(followUp.suggestionIds?.length ?? 0).toBeGreaterThan(0);
		// The accepted table is what the follow-up proposes to replace.
		expect(suggestionActions(editor, live)).toEqual(["delete-block"]);
		editor.destroy();
	});

	it("restages over an accepted whole-document rewrite", async () => {
		const editor = createSuggestEditor(
			repliesModel(["New alpha\n\nNew beta\n", MOONS_TABLE]),
		);
		seedParagraphs(editor, ["Alpha", "Beta"]);
		editor.selectText(editor.firstBlock()!.id, 0, 0);
		const { controller, sessionId, live } = await acceptFirstTurn(
			editor,
			"rewrite the whole document",
		);

		const followUp = await controller.runSessionPrompt(
			sessionId,
			"make it a table",
		);

		expect(followUp.mutationReceipt?.status).toBe("staged_suggestions");
		expect(followUp.mutationReceipt?.issues).toEqual([]);
		expect(suggestionActions(editor, live)).toEqual([
			"delete-block",
			"delete-block",
		]);
		editor.destroy();
	});

	it("still refuses when a replaced block disappears while the follow-up runs", async () => {
		let live: readonly string[] = [];
		let removed: string | null = null;
		let editorRef: Editor | null = null;
		const editor = createSuggestEditor(
			repliesModel(["New alpha\n\nNew beta\n", MOONS_TABLE], (call) => {
				if (call !== 1) return;
				// Keep the generation's own target: only the range changes.
				const target = getAIController(editorRef!)!.getState()
					.activeGeneration?.blockId;
				removed = live.find((id) => id !== target) ?? null;
				editorRef!.apply(
					[{ type: "delete-block", blockId: removed! }],
					{ origin: "collaborator" },
				);
			}),
		);
		editorRef = editor;
		seedParagraphs(editor, ["Alpha", "Beta"]);
		editor.selectText(editor.firstBlock()!.id, 0, 0);
		const accepted = await acceptFirstTurn(
			editor,
			"rewrite the whole document",
		);
		live = accepted.live;

		const followUp = await accepted.controller.runSessionPrompt(
			accepted.sessionId,
			"make it a table",
		);

		expect(removed).not.toBeNull();
		expect(editor.getBlock(removed!)).toBeNull();
		expect(followUp.mutationReceipt?.status).toBe("invalid");
		expect(followUp.mutationReceipt?.issues).toEqual([RANGE_CHANGED]);
		expect(followUp.suggestionIds ?? []).toEqual([]);
		editor.destroy();
	});
});
