import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import type { Editor } from "@input/pen-types";
import { afterEach, describe, expect, it } from "vitest";

import { createBlockNotifier } from "../field-editor/blockNotifier";

const editors: Editor[] = [];

afterEach(() => {
	for (const editor of editors.splice(0)) editor.destroy();
});

function createTwoBlockEditor(): Editor {
	const editor = createEditor({ schema: defaultSchema });
	editor.apply(
		[
			{ type: "insert-block", blockId: "a", blockType: "paragraph", props: {}, position: "last" },
			{ type: "insert-block", blockId: "b", blockType: "paragraph", props: {}, position: "last" },
		],
		{ origin: "system" },
	);
	editors.push(editor);
	return editor;
}

function type(editor: Editor, blockId: string, text: string): void {
	editor.apply([{ type: "splice-text", blockId, from: 0, to: 0, insert: text }], { origin: "user" });
}

describe("block notifier subscribers (SCALE6)", () => {
	it("calls a block subscriber with the block's id, so one function serves every block", () => {
		const editor = createTwoBlockEditor();
		const notifier = createBlockNotifier(editor);
		const calls: string[] = [];
		const onChange = (blockId: string) => calls.push(blockId);
		notifier.subscribeBlock("a", onChange);
		notifier.subscribeBlock("b", onChange);
		expect(notifier.diagnostics.blockSubscribers).toBe(2);

		type(editor, "b", "x");
		type(editor, "a", "y");
		expect(calls).toEqual(["b", "a"]);

		notifier.unsubscribeBlock("a", onChange);
		type(editor, "a", "z");
		type(editor, "b", "z");
		expect(calls).toEqual(["b", "a", "b"]);
		expect(notifier.diagnostics.blockSubscribers).toBe(1);
		notifier.unsubscribeBlock("b", onChange);
		expect(notifier.diagnostics.blockSubscribers).toBe(0);
		expect(notifier.diagnostics.sourceSubscriptions).toBe(0);
	});

	it("keeps Set semantics: the same function twice is one subscription, two functions both hear", () => {
		const editor = createTwoBlockEditor();
		const notifier = createBlockNotifier(editor);
		const first: string[] = [];
		const second: string[] = [];
		const onFirst = (blockId: string) => first.push(blockId);
		const onSecond = () => second.push("called");
		const unsubscribeFirst = notifier.subscribeBlock("a", onFirst);
		notifier.subscribeBlock("a", onFirst);
		expect(notifier.diagnostics.blockSubscribers).toBe(1);
		const unsubscribeSecond = notifier.subscribeBlock("a", onSecond);
		expect(notifier.diagnostics.blockSubscribers).toBe(2);

		type(editor, "a", "x");
		expect(first).toEqual(["a"]);
		expect(second).toEqual(["called"]);

		unsubscribeFirst();
		type(editor, "a", "y");
		expect(first).toEqual(["a"]);
		expect(second).toEqual(["called", "called"]);
		unsubscribeSecond();
		expect(notifier.diagnostics.blockSubscribers).toBe(0);
	});

	it("ignores an unsubscribe by id for a function that is not subscribed", () => {
		const editor = createTwoBlockEditor();
		const notifier = createBlockNotifier(editor);
		const calls: string[] = [];
		const onChange = (blockId: string) => calls.push(blockId);
		notifier.subscribeBlock("a", onChange);
		notifier.unsubscribeBlock("a", () => {});
		notifier.unsubscribeBlock("missing", onChange);
		type(editor, "a", "x");
		expect(calls).toEqual(["a"]);
		expect(notifier.diagnostics.blockSubscribers).toBe(1);
	});
});
