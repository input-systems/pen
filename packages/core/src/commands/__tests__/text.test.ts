import type { Editor } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import {
	convertBlock,
	deleteBackward,
	deleteForward,
	indent,
	insertLineBreak,
	insertText,
	outdent,
	splitBlock,
	toggleMark,
} from "..";
import { createTextSelection } from "../../selection/helpers";
import { replaceRangeOps } from "../rangeReplace";
import {
	caretOf,
	createCommandEditor,
	createCommandHarness,
	insertMention,
} from "./fixture";

describe("text commands", () => {
	it.each([false, true])(
		"D7 replaces with the insertion point's marks (backward = %s)",
		(backward) => {
			const editor = createCommandEditor([
				{ id: "a", type: "paragraph", text: "AB" },
				{ id: "b", type: "paragraph", text: "CD" },
			]);
			editor.apply([
				{
					type: "format-text",
					blockId: "a",
					from: 0,
					to: 2,
					marks: { bold: true },
				},
			]);
			const start = { blockId: "a", offset: 1 };
			const end = { blockId: "b", offset: 1 };
			if (backward) editor.selectTextRange(end, start);
			else editor.selectTextRange(start, end);
			createCommandHarness(editor).dispatch(insertText, { text: "X" });
			expect(editor.getBlock("a")?.inlineDeltas()).toEqual([
				{ insert: "AX", attributes: { bold: true } },
				{ insert: "D" },
			]);
			editor.destroy();
		},
	);

	it("D7 editor replacement at a link boundary respects expand none", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hi" },
		]);
		const link = { href: "https://example.com" };
		editor.apply([
			{
				type: "format-text",
				blockId: "a",
				from: 0,
				to: 2,
				marks: { link },
			},
		]);
		editor.selectText("a", 2, 2);
		editor.replaceSelection("!");
		expect(editor.getBlock("a")?.inlineDeltas()).toEqual([
			{ insert: "hi", attributes: { link } },
			{ insert: "!" },
		]);
		editor.destroy();
	});

	it("D6 preserves the position of a backward block selection", () => {
		const editor = createCommandEditor(
			["a", "b", "c", "d"].map((id) => ({
				id,
				type: "paragraph",
				text: id,
			})),
		);
		editor.selectBlocks(["c", "b"]);
		editor.replaceSelection("X");
		expect(
			editor.documentState.blockOrder.map((id) =>
				editor.getBlock(id)?.textContent(),
			),
		).toEqual(["a", "X", "d"]);
		editor.destroy();
	});

	it("N1, D7: counts inline atoms when toggling marks on the following text", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		const registry = createCommandHarness(editor);
		insertMention(editor, "a", 0);
		editor.selectText("a", 1, 2);
		registry.dispatch(toggleMark, { mark: "bold" });
		expect(editor.getBlock("a")?.inlineDeltas()[1]).toEqual({
			insert: "h",
			attributes: { bold: true },
		});
		registry.dispatch(toggleMark, { mark: "bold" });
		expect(editor.getBlock("a")?.inlineDeltas().slice(1)).toEqual([
			{ insert: "hello" },
		]);
		editor.destroy();
	});

	it("N1, D7: inherits marks at the caret on both sides of an inline atom", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Ahello" },
		]);
		const registry = createCommandHarness(editor);
		insertMention(editor, "a", 1);
		editor.selectText("a", 0, 1);
		registry.dispatch(toggleMark, { mark: "italic" });
		editor.selectText("a", 2, 3);
		registry.dispatch(toggleMark, { mark: "bold" });
		editor.selectText("a", 3, 3);
		registry.dispatch(insertText, { text: "B" });
		editor.selectText("a", 2, 2);
		registry.dispatch(insertText, { text: "C" });
		editor.selectText("a", 1, 1);
		registry.dispatch(insertText, { text: "D" });
		expect(editor.getBlock("a")?.inlineDeltas()).toEqual([
			{ insert: "AD", attributes: { italic: true } },
			expect.objectContaining({
				insert: expect.objectContaining({ type: "mention" }),
			}),
			{ insert: "C" },
			{ insert: "hB", attributes: { bold: true } },
			{ insert: "ello" },
		]);
		editor.destroy();
	});

	it("F2: backspace at an emoji deletes the whole grapheme", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hi👋z" },
		]);
		const registry = createCommandHarness(editor);
		const afterEmoji = "hi👋".length;
		editor.selectText("a", afterEmoji, afterEmoji);

		expect(
			registry.dispatch(deleteBackward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("hiz");
		expect(caretOf(editor)).toEqual({ blockId: "a", offset: 2 });
		editor.destroy();
	});

	it("delete at block boundaries merges per schema flow", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Hello" },
			{ id: "b", type: "paragraph", text: "World" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("b", 0, 0);

		expect(
			registry.dispatch(deleteBackward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("HelloWorld");
		expect(editor.getBlock("b")).toBeNull();
		expect(caretOf(editor)).toEqual({ blockId: "a", offset: 5 });
		editor.destroy();
	});

	it("backspace in an empty first code block converts it to a paragraph", () => {
		const editor = createCommandEditor([{ id: "a", type: "codeBlock" }]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 0, 0);

		expect(
			registry.dispatch(deleteBackward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("a")?.type).toBe("paragraph");
		expect(caretOf(editor)).toEqual({ blockId: "a", offset: 0 });
		editor.destroy();
	});

	it("backspace in an empty code block after another block converts it to a paragraph", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Hello" },
			{ id: "b", type: "codeBlock" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("b", 0, 0);

		expect(
			registry.dispatch(deleteBackward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("b")?.type).toBe("paragraph");
		expect(editor.getBlock("a")?.textContent()).toBe("Hello");
		expect(caretOf(editor)).toEqual({ blockId: "b", offset: 0 });
		editor.destroy();
	});

	it("backspace at the start of a code block with text merges it into the previous block", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Hello" },
			{ id: "b", type: "codeBlock", text: "code" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("b", 0, 0);

		expect(
			registry.dispatch(deleteBackward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("Hellocode");
		expect(editor.getBlock("b")).toBeNull();
		expect(caretOf(editor)).toEqual({ blockId: "a", offset: 5 });
		editor.destroy();
	});

	it("forward delete at a block end merges the next text block", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Hello" },
			{ id: "b", type: "paragraph", text: "World" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 5, 5);

		expect(
			registry.dispatch(deleteForward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("HelloWorld");
		expect(editor.getBlock("b")).toBeNull();
		expect(caretOf(editor)).toEqual({ blockId: "a", offset: 5 });
		editor.destroy();
	});

	it("delete at a structural neighbor selects the block instead of merging", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Hello" },
			{ id: "div", type: "divider" },
			{ id: "b", type: "paragraph", text: "World" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("b", 0, 0);

		expect(
			registry.dispatch(deleteBackward, { granularity: "grapheme" }),
		).toBe(true);
		expect(editor.getBlock("b")?.textContent()).toBe("World");
		expect(editor.selection).toEqual({
			type: "block",
			blockIds: ["div"],
			head: "div",
		});
		editor.destroy();
	});

	it("split inside a list continues the list", () => {
		const editor = createCommandEditor([
			{ id: "li", type: "bulletListItem", text: "onetwo" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("li", 3, 3);

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("li")?.textContent()).toBe("one");
		expect(editor.getBlock("li")?.type).toBe("bulletListItem");
		const next = caretOf(editor);
		expect(next.offset).toBe(0);
		expect(next.blockId).not.toBe("li");
		expect(editor.getBlock(next.blockId)?.type).toBe("bulletListItem");
		expect(editor.getBlock(next.blockId)?.textContent()).toBe("two");
		editor.destroy();
	});

	it("an empty list item outdents", () => {
		const editor = createCommandEditor([
			{ id: "li", type: "bulletListItem" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("li", 0, 0);

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("li")?.type).toBe("paragraph");
		editor.destroy();
	});

	it("an empty nested list item steps out one level before leaving the list", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "bulletListItem", text: "one" },
			{ id: "li", type: "bulletListItem", props: { indent: 1 } },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("li", 0, 0);

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("li")?.type).toBe("bulletListItem");
		expect(editor.getBlock("li")?.props.indent).toBe(0);
		expect(caretOf(editor)).toEqual({ blockId: "li", offset: 0 });

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("li")?.type).toBe("paragraph");
		editor.destroy();
	});

	it("Enter on an empty last line leaves a code block", () => {
		const editor = createCommandEditor([
			{ id: "code", type: "codeBlock", text: "a = 1\n" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("code", 6, 6);

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		const next = editor.getBlock("code")?.next;
		expect(editor.getBlock("code")?.textContent()).toBe("a = 1");
		expect(next?.type).toBe("paragraph");
		expect(caretOf(editor)).toEqual({ blockId: next?.id, offset: 0 });
		editor.destroy();
	});

	it("Enter elsewhere in a code block inserts a newline", () => {
		const editor = createCommandEditor([
			{ id: "code", type: "codeBlock", text: "a = 1\nb" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("code", 5, 5);

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("code")?.textContent()).toBe("a = 1\n\nb");
		expect(editor.getBlock("code")?.next ?? null).toBeNull();
		editor.destroy();
	});

	it("insertText uses explicit marks instead of inherited caret marks", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "Hi" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 2, 2);

		expect(
			registry.dispatch(insertText, {
				text: "X",
				marks: { italic: true },
			}),
		).toBe(true);
		expect(editor.getBlock("a")?.textDeltas()).toEqual([
			{ insert: "Hi" },
			{ insert: "X", attributes: { italic: true } },
		]);
		editor.destroy();
	});

	describe("D7: insertText at a collapsed caret follows the mark expand policy", () => {
		const href = "https://example.com";

		function editorWithMarkedText(marks: Record<string, unknown>): Editor {
			const editor = createCommandEditor([
				{ id: "a", type: "paragraph" },
			]);
			editor.apply([
				{
					type: "splice-text",
					blockId: "a",
					from: 0,
					to: 0,
					insert: "Hi",
					marks,
				},
			]);
			return editor;
		}

		it("does not extend a link past its end", () => {
			const editor = editorWithMarkedText({ link: { href } });
			const registry = createCommandHarness(editor);
			editor.selectText("a", 2, 2);

			expect(registry.dispatch(insertText, { text: "X" })).toBe(true);
			expect(editor.getBlock("a")?.textDeltas()).toEqual([
				{ insert: "Hi", attributes: { link: { href } } },
				{ insert: "X" },
			]);
			editor.destroy();
		});

		it("keeps an expanding mark and drops the link at the link's end", () => {
			const editor = editorWithMarkedText({ bold: true, link: { href } });
			const registry = createCommandHarness(editor);
			editor.selectText("a", 2, 2);

			expect(registry.dispatch(insertText, { text: "X" })).toBe(true);
			expect(editor.getBlock("a")?.textDeltas()).toEqual([
				{ insert: "Hi", attributes: { bold: true, link: { href } } },
				{ insert: "X", attributes: { bold: true } },
			]);
			editor.destroy();
		});

		it("extends an expand-after mark past its end", () => {
			const editor = editorWithMarkedText({ bold: true });
			const registry = createCommandHarness(editor);
			editor.selectText("a", 2, 2);

			expect(registry.dispatch(insertText, { text: "X" })).toBe(true);
			expect(editor.getBlock("a")?.textDeltas()).toEqual([
				{ insert: "HiX", attributes: { bold: true } },
			]);
			editor.destroy();
		});

		it("keeps the link for text typed inside it", () => {
			const editor = editorWithMarkedText({ link: { href } });
			const registry = createCommandHarness(editor);
			editor.selectText("a", 1, 1);

			expect(registry.dispatch(insertText, { text: "X" })).toBe(true);
			expect(editor.getBlock("a")?.textDeltas()).toEqual([
				{ insert: "HXi", attributes: { link: { href } } },
			]);
			editor.destroy();
		});
	});

	it("insertText replaces the current text selection", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 1, 4);

		expect(registry.dispatch(insertText, { text: "i" })).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("hio");
		expect(caretOf(editor)).toEqual({ blockId: "a", offset: 2 });
		editor.destroy();
	});

	it("D6: a same-block replacement deletes, then inserts at the range start", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		const selection = createTextSelection({
			anchor: { blockId: "a", offset: 4 },
			focus: { blockId: "a", offset: 1 },
		});

		expect(replaceRangeOps(editor, selection, "i", {})?.ops).toEqual([
			{ type: "splice-text", blockId: "a", from: 1, to: 4, insert: "" },
			{
				type: "splice-text",
				blockId: "a",
				from: 1,
				to: 1,
				insert: "i",
				marks: {},
			},
		]);
		editor.destroy();
	});

	it("insertLineBreak inserts a soft break", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "ab" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 1, 1);

		expect(registry.dispatch(insertLineBreak, undefined)).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("a\nb");
		editor.destroy();
	});

	it("splitBlock on a heading continues as a paragraph", () => {
		const editor = createCommandEditor([
			{ id: "h", type: "heading", text: "Title", props: { level: 2 } },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("h", 5, 5);

		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		const next = caretOf(editor);
		expect(editor.getBlock("h")?.type).toBe("heading");
		expect(editor.getBlock(next.blockId)?.type).toBe("paragraph");
		editor.destroy();
	});

	it("indent and outdent change list indent when a previous sibling allows it", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "bulletListItem", text: "one" },
			{ id: "b", type: "bulletListItem", text: "two" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("b", 0, 0);

		expect(registry.dispatch(indent, undefined)).toBe(true);
		expect(editor.getBlock("b")?.props.indent).toBe(1);
		expect(registry.dispatch(outdent, undefined)).toBe(true);
		expect(editor.getBlock("b")?.props.indent).toBe(0);
		expect(registry.dispatch(outdent, undefined)).toBe(false);
		editor.destroy();
	});

	it("toggleMark formats a text range", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 0, 5);

		expect(registry.dispatch(toggleMark, { mark: "bold" })).toBe(true);
		expect(editor.getBlock("a")?.textDeltas()).toEqual([
			{ insert: "hello", attributes: { bold: true } },
		]);
		expect(registry.dispatch(toggleMark, { mark: "bold" })).toBe(true);
		expect(editor.getBlock("a")?.textDeltas()).toEqual([
			{ insert: "hello" },
		]);
		editor.destroy();
	});

	it("convertBlock wraps convert-block with schema validation", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hi" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 0, 0);

		expect(
			registry.dispatch(convertBlock, {
				blockId: "a",
				newType: "heading",
				newProps: { level: 2 },
			}),
		).toBe(true);
		expect(editor.getBlock("a")?.type).toBe("heading");
		expect(
			registry.dispatch(convertBlock, {
				blockId: "a",
				newType: "not-a-block",
			}),
		).toBe(false);
		editor.destroy();
	});

	it("word and line delete use segmentation, not UTF-16 units", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello world" },
		]);
		const registry = createCommandHarness(editor);
		editor.selectText("a", 11, 11);

		expect(registry.dispatch(deleteBackward, { granularity: "word" })).toBe(
			true,
		);
		expect(editor.getBlock("a")?.textContent()).toBe("hello ");

		editor.selectText("a", 6, 6);
		expect(registry.dispatch(deleteBackward, { granularity: "line" })).toBe(
			true,
		);
		expect(editor.getBlock("a")?.textContent()).toBe("");
		editor.destroy();
	});
});
