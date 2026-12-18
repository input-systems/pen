import { describe, expect, it } from "vitest";
import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { toolsExtension } from "@input/pen-tools";
import type {
	DocumentOp,
	Editor,
	ModelAdapter,
	ModelStreamEvent,
} from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { EDIT_NOT_APPLIED_REASON } from "../controller/unappliedEdit";
import { aiExtension, getAIController } from "../index";
import { deltaStreamExtension } from "../stream";
import type {
	AIController,
	AIExtensionConfig,
	GenerationState,
} from "../types";

/**
 * RS3 on the text lanes. A selection rewrite or a block generation has no
 * tool call to inspect: its reply is the edit. When that reply cannot land —
 * the selection changed, the write was declined, the range could not be
 * tracked, the target block went away — the generation finishes `error` with
 * `EDIT_NOT_APPLIED_REASON` instead of `complete` (`spec/rules/ai.md` RS3,
 * `spec/packages/extensions/ai.md` "A lost position or a declined write").
 */

const CHANGED_BEFORE_COMPLETED =
	"The selected content changed before the rewrite completed.";
const CHANGED_BEFORE_STARTED =
	"The selected content changed before the rewrite started.";
const TARGET_REMOVED =
	"The target block was removed before the generation was ready.";

interface ScriptedReply {
	model: ModelAdapter;
	readonly calls: number;
}

/** Streams `deltas`; `between(index)` runs after delta `index` is consumed. */
function scriptedReply(
	deltas: readonly string[],
	hooks: { before?: () => void; between?: (index: number) => void } = {},
): ScriptedReply {
	let calls = 0;
	return {
		get calls() {
			return calls;
		},
		model: {
			async *stream() {
				calls += 1;
				hooks.before?.();
				for (const [index, delta] of deltas.entries()) {
					yield { type: "text-delta", delta } as ModelStreamEvent;
					hooks.between?.(index);
				}
				yield { type: "done" } as ModelStreamEvent;
			},
		},
	};
}

function createAIEditor(model: ModelAdapter, config: AIExtensionConfig = {}) {
	const editor = createEditor({
		schema: defaultSchema,
		extensions: [
			undoExtension(),
			deltaStreamExtension(),
			toolsExtension(),
			aiExtension({ model, ...config }),
		],
	});
	const diagnostics: string[] = [];
	editor.on("diagnostic", (event: unknown) => {
		const { code } = event as { code?: string };
		if (code) diagnostics.push(code);
	});
	return { editor, diagnostics, controller: getAIController(editor)! };
}

function seed(editor: Editor, texts: readonly string[]): string {
	const first = editor.firstBlock()!.id;
	const ops: DocumentOp[] = [];
	for (const [index, text] of texts.entries()) {
		const blockId = index === 0 ? first : `b${index + 1}`;
		if (index > 0) {
			ops.push({
				type: "insert-block",
				blockId,
				blockType: "paragraph",
				props: {},
				position: "last",
			});
		}
		ops.push({
			type: "splice-text",
			blockId,
			from: 0,
			to: 0,
			insert: text,
		});
	}
	editor.apply(ops, { origin: "system" });
	return first;
}

function texts(editor: Editor): string[] {
	return [...editor.documentState.allBlocks()].map((block) =>
		block.textContent({ resolved: true }),
	);
}

function expectReportedAsLost(
	generation: GenerationState,
	controller: AIController,
	diagnostics: readonly string[],
	issue: string,
): void {
	expect(generation.mutationReceipt?.status).toBe("invalid");
	expect(generation.mutationReceipt?.issues).toEqual([issue]);
	expect(generation.status).toBe("error");
	expect(generation.turnReason).toBe(EDIT_NOT_APPLIED_REASON);
	const session = controller
		.getState()
		.sessions.find((item) => item.id === generation.sessionId);
	expect(session?.status).toBe("error");
	expect(session?.turns.at(-1)?.status).toBe("error");
	expect(diagnostics).toContain("GENERATION_EDIT_NOT_APPLIED");
	expect(diagnostics).not.toContain("GENERATION_COMPLETE");
}

const MODES = [
	{
		mode: "direct",
		changed: CHANGED_BEFORE_COMPLETED,
		declined: "The editor declined the rewrite.",
	},
	{
		mode: "suggestions",
		changed: CHANGED_BEFORE_STARTED,
		declined: "The editor declined the streamed suggestion.",
	},
] as const;

describe("RS3: a text-lane edit that cannot land does not report success", () => {
	for (const { mode, changed, declined } of MODES) {
		it(`RS3: an inline rewrite whose selection changes before the reply lands finishes error (${mode})`, async () => {
			let editorRef: Editor | null = null;
			const reply = scriptedReply(["Alpha"], {
				before: () => {
					const blockId = editorRef!.firstBlock()!.id;
					editorRef!.apply(
						[
							{
								type: "splice-text",
								blockId,
								from: 7,
								to: 8,
								insert: "Q",
							},
						],
						{ origin: "collaborator" },
					);
				},
			});
			const { editor, controller, diagnostics } = createAIEditor(
				reply.model,
				{ mutationPreference: mode },
			);
			editorRef = editor;
			const blockId = seed(editor, ["Hello world"]);
			editor.selectText(blockId, 6, 11);
			const session = controller.startSession({
				surface: "inline-edit",
				target: "selection",
			});

			const generation = await controller.runSessionPrompt(
				session.id,
				"Make it better",
			);

			expectReportedAsLost(generation, controller, diagnostics, changed);
			expect(texts(editor)).toEqual(["Hello wQrld"]);
			editor.destroy();
		});

		it(`RS3: an inline rewrite the editor declines finishes error (${mode})`, async () => {
			const reply = scriptedReply(["Alpha"]);
			const { editor, controller, diagnostics } = createAIEditor(
				reply.model,
				{ mutationPreference: mode },
			);
			const blockId = seed(editor, ["Hello world"]);
			editor.selectText(blockId, 6, 11);
			editor.onBeforeApply(() => []);
			const session = controller.startSession({
				surface: "inline-edit",
				target: "selection",
			});

			const generation = await controller.runSessionPrompt(
				session.id,
				"Make it better",
			);

			expectReportedAsLost(generation, controller, diagnostics, declined);
			expect(texts(editor)).toEqual(["Hello world"]);
			editor.destroy();
		});

		it(`RS3: a selection whose range cannot be tracked stops before the model runs (${mode})`, async () => {
			const reply = scriptedReply(["Alpha"]);
			const { editor, controller, diagnostics } = createAIEditor(
				reply.model,
				{ mutationPreference: mode },
			);
			const blockId = seed(editor, [
				"Hello world",
				"Second line",
				"Third line",
			]);
			editor.selectTextRange(
				{ blockId, offset: 6 },
				{ blockId: "b3", offset: 5 },
			);
			const session = controller.startSession({
				surface: "inline-edit",
				target: "selection",
			});
			editor.apply([{ type: "delete-block", blockId: "b3" }], {
				origin: "collaborator",
			});

			const generation = await controller.runSessionPrompt(
				session.id,
				"Make it better",
			);

			expect(reply.calls).toBe(0);
			expectReportedAsLost(
				generation,
				controller,
				diagnostics,
				CHANGED_BEFORE_STARTED,
			);
			expect(texts(editor)).toEqual(["Hello world", "Second line"]);
			editor.destroy();
		});
	}

	it("RS3: a block generation whose target is removed mid-run reports it", async () => {
		let editorRef: Editor | null = null;
		const reply = scriptedReply(
			["| Planet | Size |\n", "| --- | --- |\n", "| Mars | small |\n"],
			{
				between: (index) => {
					if (index !== 0) return;
					editorRef!.apply(
						[{ type: "delete-block", blockId: "target" }],
						{ origin: "collaborator" },
					);
				},
			},
		);
		const { editor, controller, diagnostics } = createAIEditor(
			reply.model,
			{ suggestMode: true },
		);
		editorRef = editor;
		seed(editor, ["Intro"]);
		editor.apply(
			[
				{
					type: "insert-block",
					blockId: "target",
					blockType: "paragraph",
					props: {},
					position: "last",
				},
			],
			{ origin: "system" },
		);
		editor.selectText("target", 0, 0);
		const session = controller.startSession({
			surface: "bottom-chat",
			target: "document",
		});

		const generation = await controller.runSessionPrompt(
			session.id,
			"make a table of planets",
			{ blockId: "target" },
		);

		expect(generation.route).toBe("review");
		expectReportedAsLost(
			generation,
			controller,
			diagnostics,
			TARGET_REMOVED,
		);
		expect(controller.getSuggestions()).toEqual([]);
		expect(texts(editor)).toEqual(["Intro"]);
		editor.destroy();
	});
});
