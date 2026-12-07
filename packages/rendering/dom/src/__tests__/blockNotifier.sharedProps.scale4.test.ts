import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import type { Editor } from "@input/pen-types";
import { afterEach, describe, expect, it } from "vitest";

import { createBlockNotifier } from "../field-editor/blockNotifier";

const editors: Editor[] = [];

afterEach(() => {
	for (const editor of editors.splice(0)) editor.destroy();
});

function createHeadingEditor(levels: readonly number[]): Editor {
	const editor = createEditor({ schema: defaultSchema });
	editor.apply(
		levels.map((level, index) => ({
			type: "insert-block" as const,
			blockId: `h${index}`,
			blockType: "heading",
			props: { level },
			position: "last" as const,
		})),
		{ origin: "system" },
	);
	editors.push(editor);
	return editor;
}

describe("block notifier commit slices share equal parts (SCALE4)", () => {
	it("SCALE4: blocks of one type with equal props share one frozen props object", () => {
		const editor = createHeadingEditor([2, 2, 3]);
		const notifier = createBlockNotifier(editor);
		const props = ["h0", "h1", "h2"].map((id) => notifier.getBlockSnapshot(id).commit.props);

		expect(props[0]).toBe(props[1]);
		expect(props[2]).not.toBe(props[0]);
		expect(props[0]).toMatchObject({ level: 2 });
		expect(props[2]).toMatchObject({ level: 3 });
		expect(Object.isFrozen(props[0])).toBe(true);
		// Same type, props, revision and last commit: one slice object.
		expect(notifier.getBlockSnapshot("h0").commit).toBe(notifier.getBlockSnapshot("h1").commit);
		expect(notifier.getBlockSnapshot("h2").commit).not.toBe(notifier.getBlockSnapshot("h0").commit);
	});

	it("SCALE4: a prop change gives the block its own props without touching the shared one", () => {
		const editor = createHeadingEditor([2, 2]);
		const notifier = createBlockNotifier(editor);
		const shared = notifier.getBlockSnapshot("h0").commit.props;
		const onChange = () => {};
		notifier.subscribeBlock("h0", onChange);
		notifier.subscribeBlock("h1", onChange);

		editor.apply([{ type: "set-props", blockId: "h1", props: { level: 3 } }], { origin: "user" });

		expect(notifier.getBlockSnapshot("h0").commit.props).toBe(shared);
		expect(shared).toMatchObject({ level: 2 });
		expect(notifier.getBlockSnapshot("h1").commit.props).toMatchObject({ level: 3 });
		expect(notifier.getBlockSnapshot("h0").commit.revision).not.toBe(notifier.getBlockSnapshot("h1").commit.revision);
	});
});

describe("block notifier read context (SCALE4)", () => {
	it("SCALE4: reads in one turn share the read context, which is dropped at the end of the turn", async () => {
		const editor = createEditor({ schema: defaultSchema });
		editor.apply(
			[0, 1, 2].map((index) => ({
				type: "insert-block" as const,
				blockId: `li${index}`,
				blockType: "bulletListItem",
				props: {},
				position: "last" as const,
			})),
			{ origin: "system" },
		);
		editors.push(editor);
		const notifier = createBlockNotifier(editor);
		const context = () => (notifier as unknown as { _sharedReadContext: unknown })._sharedReadContext;

		notifier.getBlockSnapshot("li0");
		const shared = context();
		notifier.getBlockSnapshot("li1");
		expect(shared).not.toBeNull();
		expect(context()).toBe(shared);

		await Promise.resolve();
		expect(context()).toBeNull();
		expect(notifier.getBlockSnapshot("li2").list?.posinset).toBe(3);
	});
});
