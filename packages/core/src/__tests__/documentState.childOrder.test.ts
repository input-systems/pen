import type { CRDTMap, DocumentOp, Editor } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import { replaceRangeOps } from "../commands/rangeReplace";
import { documentPreorderBlockIdsFromDoc } from "../editor/documentPreorder";
import { DocumentStateImpl } from "../editor/documentState";
import { createEditor as createCoreEditor } from "../index";
import { defineBlock } from "../schema/defineBlock";
import { prop } from "../schema/prop";
import { mergeSchemas } from "../schema/registry";
import { createNestedEditor, mulberry32, randomOp } from "./fixtures/structuralEdits";
import { createDefaultSchema } from "./fixtures/testSchema";
import { noDefaultExtensionsPreset } from "./editorCore.testHelpers";

/** A children-array container (the `toggle` shape with nested children). */
const section = defineBlock("section", {
	content: [],
	isContainer: true,
});

/** A container whose children reach it through the `parentId` prop. */
const quote = defineBlock("quote", {
	content: "inline",
	isContainer: true,
	props: { parentId: prop.string().optional() },
});

const ARRAY_PARENTS = ["tg", "tg2"] as const;
const PARENT_ID_PARENTS = ["bq", "bq2"] as const;

function createEditor(): Editor {
	const schema = mergeSchemas(createDefaultSchema(), createDefaultSchema().extend([section, quote]));
	return createCoreEditor({ schema, preset: noDefaultExtensionsPreset });
}

/** Two children-array containers and two `parentId` containers, three children each. */
function createRoutedEditor(): Editor {
	const editor = createEditor();
	const setup: DocumentOp[] = [];
	for (const parent of ARRAY_PARENTS) {
		setup.push({ type: "insert-block", blockId: parent, blockType: "section", props: {}, position: "last" });
		for (let i = 0; i < 3; i += 1) {
			setup.push({
				type: "insert-block",
				blockId: `${parent}-c${i}`,
				blockType: "paragraph",
				props: {},
				position: { parent, index: i },
			});
		}
	}
	for (const parent of PARENT_ID_PARENTS) {
		setup.push({ type: "insert-block", blockId: parent, blockType: "quote", props: {}, position: "last" });
		let previous: string = parent;
		for (let i = 0; i < 3; i += 1) {
			const blockId = `${parent}-c${i}`;
			setup.push({
				type: "insert-block",
				blockId,
				blockType: "bulletListItem",
				props: { parentId: parent },
				position: { after: previous },
			});
			previous = blockId;
		}
	}
	editor.apply(setup);
	return editor;
}

function blockIds(editor: Editor): string[] {
	return [...editor.internals.doc.blocks.keys()].sort();
}

/** The nested preorder, then parentOf / childrenOf / indexOf for every stored block. */
function snapshot(editor: Editor): unknown[] {
	const state = editor.documentState;
	const perBlock = blockIds(editor).map((id) => [
		id,
		state.indexOf(id),
		state.preorderIndexOf(id),
		state.parentOf(id),
		[...state.childrenOf(id)],
		state.rootBlockIndexOf(id),
	]);
	// The top-level list too: while no root is parent-claimed it is the root
	// order itself (SCALE4), and a claim or release must split or rejoin it.
	return [[...state.preorderBlockIds()], [...state.rootBlockIds()], ...perBlock];
}

/** The incrementally kept indexes equal a full rebuild; the preorder equals the stored walk. */
function expectIndexMatchesRebuild(editor: Editor, step: string): void {
	const state = editor.documentState;
	const preorder = [...state.preorderBlockIds()];
	expect(preorder, `${step} preorder`).toEqual([...state.allBlocks()].map((block) => block.id));
	expect(preorder, `${step} preorder`).toEqual(documentPreorderBlockIdsFromDoc(editor.internals.doc));
	expect(preorder.map((id) => state.preorderIndexOf(id)), step).toEqual(preorder.map((_, index) => index));
	expect(state.preorderIndexOf("missing")).toBe(-1);
	const incremental = snapshot(editor);
	const order = [...editor.documentState.blockOrder];
	(editor.documentState as unknown as { rebuild(): void }).rebuild();
	expect(snapshot(editor), step).toEqual(incremental);
	expect([...editor.documentState.blockOrder], `${step} blockOrder`).toEqual(order);
}

function arrayChildren(editor: Editor, parent: string): string[] {
	const children = (editor.internals.doc.blocks.get(parent) as CRDTMap<unknown> | undefined)?.get("children") as
		| { toArray(): string[] }
		| undefined;
	return children?.toArray() ?? [];
}

function randomRoutedOp(editor: Editor, random: () => number, step: number): DocumentOp {
	const ids = blockIds(editor);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
	const blockId = `b${step}`;
	const roll = random();
	if (roll < 0.1) {
		return { type: "splice-text", blockId: pick(ids), from: 0, to: 0, insert: "x" };
	}
	if (roll < 0.2) {
		return { type: "insert-block", blockId, blockType: "paragraph", props: {}, position: { after: pick(ids) } };
	}
	if (roll < 0.3) {
		const parent = pick(ARRAY_PARENTS);
		return {
			type: "insert-block",
			blockId,
			blockType: "paragraph",
			props: {},
			position: { parent, index: Math.floor(random() * (arrayChildren(editor, parent).length + 1)) },
		};
	}
	if (roll < 0.4) {
		const parent = pick(PARENT_ID_PARENTS);
		const siblings = editor.documentState.childrenOf(parent);
		return {
			type: "insert-block",
			blockId,
			blockType: "bulletListItem",
			props: { parentId: parent },
			position: { after: siblings.length > 0 && random() < 0.7 ? pick(siblings) : parent },
		};
	}
	if (roll < 0.55) {
		// Reorder within (or move into) a children array.
		const parent = pick(ARRAY_PARENTS);
		const children = arrayChildren(editor, parent);
		const moved = children.length > 0 && random() < 0.8 ? pick(children) : pick(ids);
		return {
			type: "move-block",
			blockId: moved,
			position: { parent, index: Math.floor(random() * (children.length + 1)) },
		};
	}
	if (roll < 0.7) {
		// Reorder `parentId` siblings, or any block, through blockOrder.
		const parent = pick(PARENT_ID_PARENTS);
		const siblings = editor.documentState.childrenOf(parent);
		const moved = siblings.length > 0 && random() < 0.7 ? pick(siblings) : pick(ids);
		const anchor = siblings.length > 0 && random() < 0.7 ? pick(siblings) : pick(ids);
		const position = random() < 0.5 ? { after: anchor } : { before: anchor };
		return { type: "move-block", blockId: moved, position };
	}
	if (roll < 0.8) {
		return { type: "set-props", blockId: pick(ids), props: { indent: Math.floor(random() * 3) } };
	}
	if (roll < 0.88) {
		// Adopt into, or release from, a `parentId` container.
		const target = random() < 0.7 ? pick(PARENT_ID_PARENTS) : null;
		return { type: "set-props", blockId: pick(ids), props: { parentId: target } };
	}
	return { type: "delete-block", blockId: pick(ids) };
}

describe("DocumentState child order", () => {
	it("SCALE2: childrenOf follows a reorder within the same children array", () => {
		const editor = createRoutedEditor();
		expect(editor.documentState.childrenOf("tg")).toEqual(["tg-c0", "tg-c1", "tg-c2"]);
		editor.apply([{ type: "move-block", blockId: "tg-c2", position: { parent: "tg", index: 0 } }]);
		expect(arrayChildren(editor, "tg")).toEqual(["tg-c2", "tg-c0", "tg-c1"]);
		expect(editor.documentState.childrenOf("tg")).toEqual(["tg-c2", "tg-c0", "tg-c1"]);
		expect(editor.documentState.parentOf("tg-c2")).toBe("tg");
		expectIndexMatchesRebuild(editor, "after reorder");
		editor.destroy();
	});

	it("SCALE2: a range over a reordered children array deletes only the selected blocks", () => {
		const editor = createEditor();
		editor.apply([
			{ type: "insert-block", blockId: "c1", blockType: "paragraph", props: {}, position: "last" },
			{ type: "insert-block", blockId: "tg", blockType: "section", props: {}, position: "last" },
			...["k1", "k2", "k3"].map(
				(blockId, index): DocumentOp => ({
					type: "insert-block",
					blockId,
					blockType: "paragraph",
					props: {},
					position: { parent: "tg", index },
				}),
			),
			...["c1", "k1", "k2", "k3"].map(
				(blockId): DocumentOp => ({ type: "splice-text", blockId, from: 0, to: 0, insert: `${blockId} text` }),
			),
		]);
		// Warm the preorder cache before the reorder.
		expect(editor.documentState.preorderBlockIds().slice(-5)).toEqual(["c1", "tg", "k1", "k2", "k3"]);
		editor.apply([{ type: "move-block", blockId: "k3", position: { parent: "tg", index: 0 } }]);
		expect(editor.documentState.preorderBlockIds().slice(-5)).toEqual(["c1", "tg", "k3", "k1", "k2"]);

		const selection = {
			type: "text",
			anchor: { blockId: "k3", offset: 0 },
			focus: { blockId: "k1", offset: 1 },
		} as const;
		editor.selectTextRange(selection.anchor, selection.focus);
		expect(editor.getSelectedBlocks().map((block) => block.id)).toEqual(["k3", "k1"]);
		const result = replaceRangeOps(editor, selection, "");
		const deleted = (result?.ops ?? []).flatMap((op) => (op.type === "delete-block" ? [op.blockId] : []));
		expect(deleted).not.toContain("k2");
		editor.destroy();
	});

	it("SCALE2: childrenOf and the preorder follow a remote reorder within a children array", () => {
		const local = createRoutedEditor();
		const remote = createEditor();
		const sync = () => {
			const { adapter, crdtDoc } = local.internals;
			remote.internals.adapter.applyUpdate(remote.internals.crdtDoc, adapter.encodeState(crdtDoc));
		};
		sync();
		expect(remote.documentState.childrenOf("tg")).toEqual(["tg-c0", "tg-c1", "tg-c2"]);
		remote.documentState.preorderBlockIds();
		local.apply([{ type: "move-block", blockId: "tg-c2", position: { parent: "tg", index: 0 } }]);
		sync();
		expect(remote.documentState.childrenOf("tg")).toEqual(["tg-c2", "tg-c0", "tg-c1"]);
		expectIndexMatchesRebuild(remote, "after remote reorder");
		local.destroy();
		remote.destroy();
	});

	it("SCALE2: childrenOf follows a reorder of parentId-route siblings", () => {
		const editor = createRoutedEditor();
		editor.apply([{ type: "move-block", blockId: "bq-c2", position: { after: "bq" } }]);
		expect(editor.documentState.childrenOf("bq")).toEqual(["bq-c2", "bq-c0", "bq-c1"]);
		expectIndexMatchesRebuild(editor, "after reorder");
		editor.destroy();
	});

	it("SCALE2: one apply that inserts a parentId child and moves an older sibling past it keeps root order", () => {
		const editor = createRoutedEditor();
		editor.apply([
			{
				type: "insert-block",
				blockId: "bq-new",
				blockType: "paragraph",
				props: { parentId: "bq" },
				position: { after: "bq-c1" },
			},
			{ type: "move-block", blockId: "bq-c0", position: { after: "bq-c2" } },
		]);
		expect(editor.documentState.childrenOf("bq")).toEqual(["bq-c1", "bq-new", "bq-c2", "bq-c0"]);
		expectIndexMatchesRebuild(editor, "after insert and move");
		editor.destroy();
	});

	it("SCALE2: the incremental index equals a full rebuild and the preorder the stored walk over random edits on every route", () => {
		for (let seed = 1; seed <= 300; seed += 1) {
			const editor = createRoutedEditor();
			expectIndexMatchesRebuild(editor, `seed ${seed} setup`);
			const random = mulberry32(seed);
			for (let step = 0; step < 30; step += 1) {
				const op = randomRoutedOp(editor, random, step);
				const before = editor.documentState.preorderBlockIds();
				editor.apply([op]);
				if (op.type === "splice-text") {
					// Identity-stable across a text edit, a container's own
					// included: only a `children` array edit moves it.
					expect(editor.documentState.preorderBlockIds()).toBe(before);
				}
				expectIndexMatchesRebuild(editor, `seed ${seed} step ${step} ${JSON.stringify(op)}`);
			}
			editor.destroy();
		}
	}, 60_000);
});

describe("DocumentState children-array edits", () => {
	it("SCALE2: a children-array edit advances the indexes and patches the preorder without a rebuild", () => {
		const read = (source: DocumentStateImpl) => {
			const order = [...source.preorderBlockIds()];
			return {
				order,
				positions: order.map((id) => source.preorderIndexOf(id)),
				roots: [...source.rootBlockIds()],
				perBlock: order.map((id) => [id, source.parentOf(id), [...source.childrenOf(id)]]),
			};
		};
		for (let seed = 1; seed <= 8; seed += 1) {
			const editor = createNestedEditor();
			const state = editor.documentState as unknown as DocumentStateImpl;
			let rebuilds = 0;
			const rebuild = state.rebuild.bind(state);
			state.rebuild = () => {
				rebuilds += 1;
				rebuild();
			};
			const random = mulberry32(seed);
			for (let step = 0; step < 80; step += 1) {
				const parent = random() < 0.5 ? "cols" : "cols2";
				const index = Math.floor(random() * 3);
				// Half the steps edit inside an array: an insert, or a move of a
				// child between or within the two arrays.
				const nested = state.preorderBlockIds().filter((id) => {
					const owner = state.parentOf(id);
					return owner === "cols" || owner === "cols2";
				});
				const op: DocumentOp =
					random() < 0.5
						? randomOp(editor, random, step)
						: nested.length > 0 && random() < 0.5
							? { type: "move-block", blockId: nested[Math.floor(random() * nested.length)]!, position: { parent, index } }
							: { type: "insert-block", blockId: `n${step}`, blockType: "paragraph", props: {}, position: { parent, index } };
				const before = rebuilds;
				const preorder = state.preorderBlockIds();
				editor.apply([op]);
				if (op.type === "insert-block" && typeof op.position === "object" && "parent" in op.position) {
					expect(rebuilds, `seed ${seed} step ${step} array insert rebuilt`).toBe(before);
				}
				if (op.type === "splice-text") {
					// Identity-stable across a text edit, a container's own
					// included: only a `children` array edit moves it.
					expect(state.preorderBlockIds()).toBe(preorder);
				}
				expectIndexMatchesRebuild(editor, `seed ${seed} step ${step} ${JSON.stringify(op)}`);
				const { doc, crdtDoc } = editor.internals;
				const fresh = new DocumentStateImpl(doc, crdtDoc, editor.schema, state.documentProfile);
				expect(read(state), `seed ${seed} step ${step} ${JSON.stringify(op)}`).toEqual(read(fresh));
			}
			editor.destroy();
		}
	});
});
