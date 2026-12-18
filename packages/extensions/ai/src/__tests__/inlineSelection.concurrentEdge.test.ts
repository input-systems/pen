import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { createModelDouble } from "@input/pen-test";
import { toolsExtension } from "@input/pen-tools";
import type { Editor } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { afterEach, describe, expect, it } from "vitest";
import { aiExtension, getAIController } from "../index";
import { deltaStreamExtension } from "../stream";

/**
 * A selection rewrite lands on the selection's tracked range, so text a
 * collaborator inserts at or before its start while the reply streams stays
 * outside it (AN2). The inline turn has to re-anchor on where the rewrite
 * landed rather than on the request-time offsets, or a follow-up prompt
 * rewrites the collaborator's text or unselected text before it (I13).
 */
describe("inline turn re-anchors on its staged rewrite after a concurrent edit before it", () => {
	let editor: Editor;
	afterEach(() => editor.destroy());

	async function rewriteWithConcurrentInsert(offset: number) {
		const model = createModelDouble({
			responses: [{ text: "X" }, { text: "Y" }],
		});
		const stream = model.stream.bind(model);
		let concurrentEdit: (() => void) | null = () =>
			editor.apply(
				[
					{
						type: "splice-text",
						blockId: editor.firstBlock()!.id,
						from: offset,
						to: offset,
						insert: "K",
					},
				],
				{ origin: "collaborator" },
			);
		model.stream = async function* (options) {
			const edit = concurrentEdit;
			concurrentEdit = null;
			edit?.();
			yield* stream(options);
		};
		editor = createEditor({
			schema: defaultSchema,
			extensions: [
				undoExtension(),
				deltaStreamExtension(),
				toolsExtension(),
				aiExtension({ model, mutationPreference: "suggestions" }),
			],
		});
		await editor.whenReady();
		const blockId = editor.firstBlock()!.id;
		editor.apply(
			[{ type: "splice-text", blockId, from: 0, to: 0, insert: "ZAB" }],
			{ origin: "system" },
		);
		editor.selectText(blockId, 1, 2);
		const controller = getAIController(editor)!;
		const session = controller.startSession({
			surface: "inline-edit",
			target: "selection",
		});
		const generation = await controller.runSessionPrompt(
			session.id,
			"Make it better",
		);
		const readSession = () =>
			controller.getSessions().find((item) => item.id === session.id)!;
		return {
			blockId,
			controller,
			generation,
			readSession,
			anchoredText: () => {
				const anchor = readSession().turns.at(-1)?.anchor;
				return anchor?.blockId
					? editor
							.getBlock(anchor.blockId)
							?.textContent()
							.slice(anchor.from, anchor.to)
					: undefined;
			},
		};
	}

	const cases = [
		{ offset: 0, staged: "KZAXB", accepted: "KZXB", followUp: "KZYB" },
		{ offset: 1, staged: "ZKAXB", accepted: "ZKXB", followUp: "ZKYB" },
	];

	it.each(cases)(
		"AN2 / I13: anchors the turn under review on the staged text (insert at $offset)",
		async ({ offset, staged }) => {
			const { blockId, generation, readSession, anchoredText } =
				await rewriteWithConcurrentInsert(offset);

			expect(generation.mutationReceipt?.status).toBe(
				"staged_suggestions",
			);
			expect(editor.getBlock(blockId)!.textContent()).toBe(staged);
			expect(readSession().turns.at(-1)?.status).toBe("review");
			expect(anchoredText()).toBe("AX");
		},
	);

	it.each(cases)(
		"AN2 / I13: a follow-up after accepting the turn rewrites only its text (insert at $offset)",
		async ({ offset, accepted, followUp }) => {
			const { blockId, controller, readSession, anchoredText } =
				await rewriteWithConcurrentInsert(offset);
			const session = readSession();

			expect(
				controller.acceptSessionTurn(
					session.id,
					session.turns.at(-1)!.id,
				),
			).toBe(true);
			expect(editor.getBlock(blockId)!.textContent()).toBe(accepted);
			expect(anchoredText()).toBe("X");

			const generation = await controller.runSessionPrompt(
				session.id,
				"Make it shorter",
			);
			expect(generation.mutationReceipt?.status).toBe(
				"staged_suggestions",
			);
			controller.acceptAllSuggestions();
			expect(editor.getBlock(blockId)!.textContent()).toBe(followUp);
		},
	);
});
