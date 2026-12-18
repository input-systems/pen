import { describe, expect, it } from "vitest";
import {
	commandHandler,
	createHeadlessEditor,
	defineCommand,
	defineExtension,
	getCommandRegistry,
	keymapFacet,
	toggleMark,
	type ToggleMarkParam,
} from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import {
	FIELD_EDITOR_SLOT_KEY,
	type Editor,
	type FacetProvider,
	type InlineDelta,
} from "@input/pen-types";
import {
	richTextShortcutsExtension,
	setInlineMark,
	toggleInlineMark,
} from "../index";

const hostBold = defineCommand("host.bold");
const LINK = { href: "https://example.com" };

/** "hello" in the first block, with a rich-text field that records pending-mark calls. */
function markEditor(facets: FacetProvider[]) {
	const editor = createHeadlessEditor({
		schema: defaultSchema,
		extensions: [
			richTextShortcutsExtension(),
			defineExtension({ name: "host", facets }),
		],
	});
	const fieldCalls: string[] = [];
	editor.internals.assignSlot(FIELD_EDITOR_SLOT_KEY, {
		inputMode: "richtext",
		isEditing: true,
		togglePendingMark(mark: string) {
			fieldCalls.push(`toggle:${mark}`);
			return true;
		},
		clearPendingMarks() {
			fieldCalls.push("clear");
		},
	});
	const blockId = editor.firstBlock()!.id;
	editor.apply(
		[{ type: "splice-text", blockId, from: 0, to: 0, insert: "hello" }],
		{ origin: "user" },
	);
	const diagnostics: string[] = [];
	editor.on("diagnostic", (event) => diagnostics.push(event.code));
	return {
		editor,
		blockId,
		fieldCalls,
		diagnostics,
		registry: getCommandRegistry(editor)!,
		deltas: (): InlineDelta[] => editor.getBlock(blockId)!.inlineDeltas(),
	};
}

function pressModB(editor: Editor): boolean {
	const bold = editor
		.facet(keymapFacet)
		.find((binding) => binding.key === "Mod-b");
	return bold!.handler(editor, {} as KeyboardEvent);
}

describe("toggleInlineMark / setInlineMark inside command handlers", () => {
	it("D3: a host command arms a pending mark at a collapsed caret", () => {
		const { editor, blockId, fieldCalls, registry } = markEditor([
			commandHandler(hostBold, (current) =>
				toggleInlineMark(current, "bold"),
			),
		]);
		editor.selectText(blockId, 2, 2);

		expect(registry.dispatch(hostBold, undefined)).toBe(true);
		expect(fieldCalls).toEqual(["toggle:bold"]);
		editor.destroy();
	});

	it("D3: a host command formats the range before its handler returns", () => {
		let seenInHandler: InlineDelta[] = [];
		const { editor, blockId, registry, deltas } = markEditor([
			commandHandler(hostBold, (current) => {
				const toggled = toggleInlineMark(current, "bold");
				const linked = setInlineMark(current, "link", LINK);
				seenInHandler = current.getBlock(blockId)!.inlineDeltas();
				return toggled && linked;
			}),
		]);
		editor.selectText(blockId, 0, 5);

		expect(registry.dispatch(hostBold, undefined)).toBe(true);
		const formatted = [
			{ insert: "hello", attributes: { bold: true, link: LINK } },
		];
		expect(seenInHandler).toEqual(formatted);
		expect(deltas()).toEqual(formatted);
		editor.destroy();
	});

	it("D3: a pen.toggleMark override that delegates to toggleInlineMark runs once", () => {
		let calls = 0;
		const override = (current: Editor, param: ToggleMarkParam) => {
			calls += 1;
			// Guards the test: a re-queued override would otherwise never stop.
			if (calls > 5) throw new Error("override re-entered");
			return toggleInlineMark(current, param.mark);
		};
		const { editor, blockId, fieldCalls, diagnostics, registry, deltas } =
			markEditor([commandHandler(toggleMark, override, "highest")]);

		editor.selectText(blockId, 0, 5);
		expect(registry.dispatch(toggleMark, { mark: "bold" })).toBe(true);
		expect(calls).toBe(1);
		expect(deltas()).toEqual([
			{ insert: "hello", attributes: { bold: true } },
		]);

		editor.selectText(blockId, 5, 5);
		fieldCalls.length = 0;
		expect(pressModB(editor)).toBe(true);
		expect(calls).toBe(2);
		expect(fieldCalls).toEqual(["toggle:bold"]);
		expect(diagnostics).toEqual([]);
		editor.destroy();
	});

	it("D4: canDispatch agrees with dispatch and leaves the document and pending marks alone", () => {
		const { editor, blockId, fieldCalls, registry, deltas } = markEditor([
			commandHandler(hostBold, (current) =>
				toggleInlineMark(current, "bold"),
			),
		]);

		editor.selectText(blockId, 0, 5);
		expect(registry.canDispatch(hostBold, undefined)).toBe(true);
		expect(deltas()).toEqual([{ insert: "hello" }]);
		expect(registry.dispatch(hostBold, undefined)).toBe(true);
		expect(deltas()).toEqual([
			{ insert: "hello", attributes: { bold: true } },
		]);

		editor.selectText(blockId, 5, 5);
		fieldCalls.length = 0;
		expect(registry.canDispatch(hostBold, undefined)).toBe(true);
		expect(fieldCalls).toEqual([]);
		expect(registry.dispatch(hostBold, undefined)).toBe(true);
		expect(fieldCalls).toEqual(["toggle:bold"]);
		editor.destroy();
	});
});
