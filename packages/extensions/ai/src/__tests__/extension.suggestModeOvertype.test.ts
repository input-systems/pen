import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import { toolsExtension } from "@input/pen-tools";
import type { Editor } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { describe, expect, it } from "vitest";

import { acceptAllSuggestions, aiExtension } from "../index";
import { deltaStreamExtension } from "../stream";

type SuggestionRun = [text: string, action: string | null];

function suggestionRuns(editor: Editor, blockId: string): SuggestionRun[] {
	const runs: SuggestionRun[] = [];
	for (const delta of editor.getBlock(blockId)!.textDeltas()) {
		if (typeof delta.insert !== "string") continue;
		const suggestion = delta.attributes?.suggestion as
			| { action?: string }
			| undefined;
		const action = suggestion?.action ?? null;
		const last = runs.at(-1);
		if (last && last[1] === action) last[0] += delta.insert;
		else runs.push([delta.insert, action]);
	}
	return runs;
}

describe("aiExtension: typing over a selection in suggest mode", () => {
	it("D6: stages the typed word before the struck text and keeps the caret after it", () => {
		const editor = createEditor({
			schema: defaultSchema,
			extensions: [
				undoExtension(),
				deltaStreamExtension(),
				toolsExtension(),
				aiExtension({ suggestMode: true, author: "tester" }),
			],
		});
		const blockId = editor.firstBlock()!.id;
		editor.apply(
			[
				{
					type: "splice-text",
					blockId,
					from: 0,
					to: 0,
					insert: "Hello world",
				},
			],
			{ origin: "system" },
		);

		editor.selectTextRange({ blockId, offset: 6 }, { blockId, offset: 11 });
		for (const character of "Earth") {
			editor.replaceSelection(character, { origin: "user" });
		}

		expect(suggestionRuns(editor, blockId)).toEqual([
			["Hello ", null],
			["Earth", "insert"],
			["world", "delete"],
		]);
		expect(editor.selection).toMatchObject({
			type: "text",
			anchor: { blockId, offset: 11 },
			focus: { blockId, offset: 11 },
		});

		acceptAllSuggestions(editor);
		expect(editor.getBlock(blockId)!.textContent()).toBe("Hello Earth");

		editor.destroy();
	});
});
