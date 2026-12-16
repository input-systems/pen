// @vitest-environment jsdom
import { createEditor } from "@input/pen-core";
import { defaultSchema } from "@input/pen-schema";
import type { DocumentOp } from "@input/pen-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isForeignNativeTextEntryTarget } from "../../utils/textEntryTarget";
import { DATA_ATTRS } from "../../utils/dataAttributes";
import { createDocumentTree } from "../documentTree";
import { mountEditor } from "../mountEditor";
import { FieldEditorImpl } from "../../field-editor/fieldEditorImpl";
import { createBlockNotifier } from "../../field-editor/blockNotifier";

type SurfaceMode = "inactive" | "single" | "expanded" | "block";

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	document.body.replaceChildren();
});

/** `mountEditor` over the first block plus `blocks`, each holding its id (or `text`) as text. */
function mount(blocks: Array<{ id: string; type: string; text?: string }> = []) {
	const editor = createEditor({ schema: defaultSchema });
	const ops: DocumentOp[] = blocks.flatMap(({ id, type, text }) => [
		{ type: "insert-block", blockId: id, blockType: type, props: {}, position: "last" } as const,
		{ type: "splice-text", blockId: id, from: 0, to: 0, insert: text ?? id } as const,
	]);
	if (ops.length > 0) editor.apply(ops, { origin: "system" });
	const root = document.createElement("div");
	document.body.append(root);
	const mounted = mountEditor(editor, root);
	cleanups.push(() => {
		mounted.destroy();
		editor.destroy();
	});
	const host = root.querySelector(`[${DATA_ATTRS.editorBlocksHost}]`) as HTMLElement;
	return { editor, mounted, host, first: editor.firstBlock()!.id };
}

/** The host's top-level elements (blocks and list groups), read through its SCALE6 chunk wrappers. */
function topLevel(host: Element): Element[] {
	return [...host.children].flatMap((child) =>
		child.hasAttribute(DATA_ATTRS.blockChunk) ? [...child.children] : [child],
	);
}

/** The host's structure: block ids, with each list group as a nested array. */
function structure(host: Element): unknown[] {
	return topLevel(host).map((child) =>
		child.hasAttribute("data-pen-list-group")
			? [...child.children].map((item) => item.getAttribute("data-block-id"))
			: child.getAttribute("data-block-id"),
	);
}

/** The block ids of each chunk wrapper, in order. */
function chunks(host: Element): string[][] {
	return [...host.children].map((chunk) => {
		expect(chunk.hasAttribute(DATA_ATTRS.blockChunk)).toBe(true);
		return [...chunk.children].map((child) => child.getAttribute("data-block-id") ?? "group");
	});
}

function paragraphs(count: number, from = 1) {
	return Array.from({ length: count }, (_, index) => ({
		id: `b${index + from}`,
		type: "paragraph",
		text: `block ${index + from}`,
	}));
}

/** The block ids whose element subtree saw a DOM mutation. */
function touchedBlocks(records: MutationRecord[]): string[] {
	const ids = new Set<string>();
	for (const record of records) {
		const node = record.target instanceof Element ? record.target : record.target.parentElement;
		const id = node?.closest("[data-pen-editor-block]")?.getAttribute("data-block-id");
		if (id) ids.add(id);
	}
	return [...ids];
}

describe("vanilla document tree", () => {
	it("AX1: mountEditor groups list runs and reorder moves nodes without recreating them", () => {
		const types = ["bulletListItem", "bulletListItem", "paragraph", "bulletListItem"];
		const { editor, host, first } = mount(types.map((type, index) => ({ id: `b${index + 1}`, type })));
		expect(structure(host)).toEqual([first, ["b1", "b2"], "b3", ["b4"]]);

		const group = host.querySelector("[data-pen-list-group]") as HTMLElement;
		expect(group.getAttribute("role")).toBe("list");
		expect(group.getAttribute("style")).toBeNull();
		const b2 = host.querySelector('[data-block-id="b2"]') as HTMLElement;
		expect(b2.getAttribute("role")).toBe("listitem");
		expect(b2.getAttribute("aria-level")).toBe("1");
		expect(b2.getAttribute("aria-posinset")).toBe("2");
		expect(b2.getAttribute("aria-setsize")).toBe("2");
		expect(host.querySelector('[data-block-id="b3"]')?.hasAttribute("role")).toBe(false);
		expect(host.querySelectorAll("ul, ol, li")).toHaveLength(0);

		// Converting the paragraph between the runs merges them; the list items'
		// nodes move. The converted block is rebuilt with a separate inline host,
		// so its editable surface never takes the list-item role.
		const nodes = new Map(["b1", "b2", "b4"].map((id) => [id, host.querySelector(`[data-block-id="${id}"]`)]));
		editor.apply([{ type: "set-props", blockId: "b3", props: { type: "bulletListItem" } }], { origin: "user" });
		expect(structure(host)).toEqual([first, ["b1", "b2", "b3", "b4"]]);
		const b3 = host.querySelector('[data-block-id="b3"]') as HTMLElement;
		expect(b3.hasAttribute(DATA_ATTRS.inlineContent)).toBe(false);
		expect(b3.querySelector(`[${DATA_ATTRS.inlineContent}]`)).not.toBeNull();
		nodes.set("b3", b3);
		expect(host.querySelectorAll("[data-pen-list-group]")).toHaveLength(1);
		expect(host.querySelector('[data-block-id="b4"]')?.getAttribute("aria-posinset")).toBe("4");

		// A move out of the group and back keeps every node.
		editor.apply([{ type: "move-block", blockId: "b2", position: { before: first } }], { origin: "user" });
		expect(structure(host)).toEqual([["b2"], first, ["b1", "b3", "b4"]]);
		editor.apply([{ type: "move-block", blockId: "b2", position: { after: "b1" } }], { origin: "user" });
		expect(structure(host)).toEqual([first, ["b1", "b2", "b3", "b4"]]);
		for (const [id, node] of nodes) {
			expect(host.querySelector(`[data-block-id="${id}"]`)).toBe(node);
		}

		// Leaving the list drops the item attributes.
		editor.apply([{ type: "set-props", blockId: "b4", props: { type: "paragraph" } }], { origin: "user" });
		const b4 = host.querySelector('[data-block-id="b4"]') as HTMLElement;
		expect(b4.hasAttribute("role")).toBe(false);
		expect(b4.hasAttribute("aria-setsize")).toBe(false);
		expect(structure(host)).toEqual([first, ["b1", "b2", "b3"], "b4"]);
	});

	it("RI6, SCALE6: an empty list item renders its first child and clears its last", () => {
		const { editor, host } = mount([{ id: "item", type: "numberedListItem" }]);
		const item = host.querySelector('[data-block-id="item"]')!;
		editor.apply(
			[{
				type: "insert-block",
				blockId: "child",
				blockType: "paragraph",
				props: { parentId: "item" },
				position: "last",
			}],
			{ origin: "user" },
		);
		expect(item.querySelector('[data-block-id="child"]')).not.toBeNull();

		editor.apply([{ type: "delete-block", blockId: "child" }], { origin: "user" });
		expect(item.querySelector('[data-block-id="child"]')).toBeNull();
	});

	it("SCALE6: the vanilla tree updates only notified blocks", () => {
		const blocks = Array.from({ length: 199 }, (_, index) => ({
			id: `b${index + 1}`,
			type: "paragraph",
			text: `block ${index + 1}`,
		}));
		const { editor, host } = mount(blocks);
		expect(topLevel(host)).toHaveLength(200);

		const observer = new MutationObserver(() => {});
		observer.observe(host, { subtree: true, childList: true, attributes: true, characterData: true });
		editor.apply([{ type: "splice-text", blockId: "b50", from: 0, to: 0, insert: "x" }], { origin: "user" });
		expect(touchedBlocks(observer.takeRecords())).toEqual(["b50"]);
		expect(host.querySelector('[data-block-id="b50"]')?.textContent).toBe("xblock 50");

		// A reorder moves only the node out of place.
		editor.apply([{ type: "move-block", blockId: "b150", position: { after: "b10" } }]);
		const moved = observer
			.takeRecords()
			.filter((record) => record.type === "childList")
			.flatMap((record) => [...record.addedNodes]);
		expect(moved.map((node) => (node as Element).getAttribute("data-block-id"))).toEqual(["b150"]);
		observer.disconnect();
		const order = topLevel(host).map((element) => element.getAttribute("data-block-id"));
		expect(order.indexOf("b150")).toBe(order.indexOf("b10") + 1);
	});

	it("SCALE6: a text block is one element cloned from its type's prototype, with its own attributes and the RI1/RI5 styles", () => {
		const { editor, host, first } = mount([
			{ id: "p1", type: "paragraph" },
			{ id: "p2", type: "paragraph" },
			{ id: "h1", type: "heading" },
		]);
		const block = (id: string) => host.querySelector(`[data-block-id="${id}"]`) as HTMLElement;
		for (const id of [first, "p1", "p2", "h1"]) {
			const element = block(id);
			expect(element.tagName).toBe("DIV");
			expect(element.getAttribute(DATA_ATTRS.editorBlock)).toBe("");
			expect(element.getAttribute("tabindex")).toBe("-1");
			// The block host is its own inline content and type host.
			expect(element.hasAttribute(DATA_ATTRS.inlineContent)).toBe(true);
			expect(element.hasAttribute(DATA_ATTRS.fieldEditorSurface)).toBe(true);
			expect(element.getAttribute("style")).toBe("unicode-bidi: isolate; white-space: pre-wrap;");
			expect(element.getAttribute(DATA_ATTRS.blockType)).toBe(editor.getBlock(id)!.type);
			// No nested host: only text, or the empty block's line break.
			expect([...element.children].every((child) => child.tagName === "BR")).toBe(true);
			expect(element.textContent).toBe(id === first ? "" : id);
			expect(host.querySelector(`[${DATA_ATTRS.editorBlock}][${DATA_ATTRS.blockType}="${element.getAttribute(DATA_ATTRS.blockType)}"]`)).not.toBeNull();
		}

		// A clone's own writes never reach its siblings or the next clone.
		editor.apply([{ type: "set-props", blockId: "p1", props: { type: "heading", level: 2 } }], { origin: "user" });
		editor.apply([{ type: "set-props", blockId: "p2", props: { textAlignment: "center" } }], { origin: "user" });
		expect(block("p1").getAttribute(DATA_ATTRS.blockType)).toBe("heading");
		expect(block("p2").getAttribute(DATA_ATTRS.blockType)).toBe("paragraph");
		expect(block("p2").style.textAlign).toBe("center");
		expect(block(first).style.textAlign).toBe("");
		editor.apply([{ type: "insert-block", blockId: "p3", blockType: "paragraph", props: {}, position: "last" }], {
			origin: "user",
		});
		expect(block("p3").getAttribute("style")).toBe("unicode-bidi: isolate; white-space: pre-wrap;");
		expect(block("p3").getAttribute(DATA_ATTRS.blockType)).toBe("paragraph");
	});

	it("SCALE6: the root list renders in chunk wrappers that an edit only grows, splits or merges locally", () => {
		const { editor, host, first } = mount(paragraphs(299));
		const initial = chunks(host);
		expect(initial.flat()).toEqual([first, ...paragraphs(299).map((block) => block.id)]);
		for (const chunk of initial) expect(chunk.length).toBeLessThanOrEqual(128);
		expect(initial.length).toBeGreaterThan(1);

		// Typing touches no wrapper.
		const observer = new MutationObserver(() => {});
		observer.observe(host, { childList: true });
		editor.apply([{ type: "splice-text", blockId: "b100", from: 0, to: 0, insert: "x" }], { origin: "user" });
		expect(observer.takeRecords()).toHaveLength(0);
		observer.disconnect();

		// An inserted block joins the chunk of the block before it; no other chunk changes.
		const chunkOfB100 = host.querySelector('[data-block-id="b100"]')!.parentElement;
		editor.apply([{ type: "insert-block", blockId: "new", blockType: "paragraph", props: {}, position: { after: "b100" } }], { origin: "user" });
		expect(host.querySelector('[data-block-id="new"]')!.parentElement).toBe(chunkOfB100);
		const afterInsert = chunks(host);
		expect(afterInsert.filter((chunk) => !chunk.includes("new"))).toEqual(initial.filter((chunk) => !chunk.includes("b100")));

		// A block inserted before the first block joins the first chunk.
		editor.apply([{ type: "insert-block", blockId: "top", blockType: "paragraph", props: {}, position: { before: first } }], { origin: "user" });
		expect(chunks(host)[0][0]).toBe("top");
		expect(chunks(host)).toHaveLength(afterInsert.length);

		// A chunk that outgrows the limit splits; nodes move, never recreated.
		const nodes = new Map(topLevel(host).map((element) => [element.getAttribute("data-block-id"), element]));
		const grow = paragraphs(130, 1000).map((block, index, all) => ({
			type: "insert-block" as const,
			blockId: block.id,
			blockType: "paragraph",
			props: {},
			position: { after: index === 0 ? "b100" : all[index - 1].id },
		}));
		editor.apply(grow, { origin: "user" });
		const grown = chunks(host);
		for (const chunk of grown) expect(chunk.length).toBeLessThanOrEqual(128);
		expect(grown.flat().filter((id) => nodes.has(id))).toEqual([...nodes.keys()]);
		for (const [id, node] of nodes) expect(host.querySelector(`[data-block-id="${id}"]`)).toBe(node);

		// Deleting most of a chunk merges what is left into the chunk before it.
		const lastChunk = grown.at(-1)!;
		editor.apply(lastChunk.slice(0, -2).map((blockId) => ({ type: "delete-block" as const, blockId })), { origin: "user" });
		const merged = chunks(host);
		expect(merged).toHaveLength(grown.length - 1);
		expect(merged.at(-1)!.slice(-2)).toEqual(lastChunk.slice(-2));
	});

	it("P4: the vanilla tree acks each block element it creates, connected, in the commit's turn", () => {
		const { editor, mounted } = mount();
		const ack = vi.spyOn(mounted.fieldEditor, "ackBlockMounted");

		editor.apply([{ type: "insert-block", blockId: "added", blockType: "paragraph", props: {}, position: "last" }]);

		const acked = ack.mock.calls.filter(([blockId]) => blockId === "added");
		expect(acked).toHaveLength(1);
		const element = acked[0]![1];
		expect(element.isConnected).toBe(true);
		expect(element.getAttribute(DATA_ATTRS.blockId)).toBe("added");
	});

	it("P4, SCALE6: the first sync builds the tree detached, inserts it once, and acks connected elements", () => {
		const editor = createEditor({ schema: defaultSchema });
		editor.apply(
			paragraphs(3).flatMap(({ id, type, text }) => [
				{ type: "insert-block", blockId: id, blockType: type, props: {}, position: "last" } as const,
				{ type: "splice-text", blockId: id, from: 0, to: 0, insert: text } as const,
			]),
			{ origin: "system" },
		);
		const root = document.createElement("div");
		document.body.append(root);
		const observer = new MutationObserver(() => {});
		observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
		const connectedAtAck: boolean[] = [];
		const ack = vi
			.spyOn(FieldEditorImpl.prototype, "ackBlockMounted")
			.mockImplementation((_blockId, element) => {
				connectedAtAck.push(element.isConnected);
			});
		const mounted = mountEditor(editor, root);
		cleanups.push(() => {
			ack.mockRestore();
			mounted.destroy();
			editor.destroy();
		});
		const records = observer.takeRecords();
		observer.disconnect();

		expect(connectedAtAck).toEqual([true, true, true, true]);
		const host = root.querySelector(`[${DATA_ATTRS.editorBlocksHost}]`)!;
		expect(structure(host)).toEqual([editor.firstBlock()!.id, "b1", "b2", "b3"]);
		// No node was inserted into the connected blocks host: the content
		// subtree entered the root whole.
		expect(records.filter((record) => host.contains(record.target) || record.target === host)).toEqual([]);
		const inserted = records.flatMap((record) => [...record.addedNodes]);
		expect(inserted.filter((node) => (node as Element).contains?.(host))).toHaveLength(1);
	});

	it("P4: a selection written to a block before it mounts is projected by that block's ack", () => {
		const { editor, mounted } = mount();
		const fieldEditor = mounted.fieldEditor as unknown as { projector: { lastProjectedVersion: number } };

		editor.apply([
			{ type: "insert-block", blockId: "added", blockType: "paragraph", props: {}, position: "last" },
			{ type: "splice-text", blockId: "added", from: 0, to: 0, insert: "Hi" },
		]);
		mounted.fieldEditor.activateTextSelection("added", 2, 2);

		expect(editor.selection).toMatchObject({ type: "text", anchor: { blockId: "added", offset: 2 } });
		expect(fieldEditor.projector.lastProjectedVersion).toBeGreaterThan(0);
	});
});

/** A document tree over a notifier whose surface mode the test sets. */
function mountTree() {
	const editor = createEditor({ schema: defaultSchema });
	let mode: SurfaceMode = "inactive";
	const surfaceListeners = new Set<() => void>();
	const fieldEditor = {
		blockNotifier: {
			subscribeListSegments: () => () => {},
			getListSegments: () => [],
			subscribeBlock: () => () => {},
			unsubscribeBlock: () => {},
			subscribeSurface: (listener: () => void) => {
				surfaceListeners.add(listener);
				return () => surfaceListeners.delete(listener);
			},
			getSurfaceSnapshot: () => ({ mode, activeBlockIds: [] }),
		},
		ackBlockMounted: () => {},
	};
	const root = document.createElement("div");
	root.setAttribute(DATA_ATTRS.editorRoot, "");
	document.body.append(root);
	const tree = createDocumentTree(editor, fieldEditor as never, root);
	cleanups.push(() => {
		tree.destroy();
		editor.destroy();
	});
	const setMode = (next: SurfaceMode) => {
		mode = next;
		for (const listener of surfaceListeners) listener();
	};
	return { root, blocksHost: tree.blocksHost, setMode, surfaceListeners, tree };
}

describe("vanilla block shells", () => {
	/** The block element's own attributes, in document order. */
	function attributes(element: Element): Array<[string, string]> {
		return [...element.attributes].map((attribute) => [attribute.name, attribute.value]);
	}

	it("RI1, RI5: every block gets its own copy of the shell, attributes and inline styles included", () => {
		const { editor, host } = mount([
			{ id: "p1", type: "paragraph" },
			{ id: "p2", type: "paragraph" },
		]);
		editor.apply(
			[{ type: "insert-block", blockId: "rule", blockType: "divider", props: {}, position: "last" }],
			{ origin: "system" },
		);
		const block = (id: string) => host.querySelector(`[data-block-id="${id}"]`) as HTMLElement;

		const p1 = block("p1");
		const p2 = block("p2");
		expect(attributes(p1).slice(0, 7)).toEqual([
			[DATA_ATTRS.editorBlock, ""],
			[DATA_ATTRS.blockId, "p1"],
			["tabindex", "-1"],
			[DATA_ATTRS.inlineContent, ""],
			[DATA_ATTRS.fieldEditorSurface, ""],
			["style", "unicode-bidi: isolate; white-space: pre-wrap;"],
			[DATA_ATTRS.blockType, "paragraph"],
		]);
		const inline = p1;
		expect(p1.textContent).toBe("p1");

		const rule = block("rule");
		expect(rule.querySelector(`[${DATA_ATTRS.inlineContent}]`)).toBeNull();
		expect(rule.firstElementChild?.tagName).toBe("DIV");

		// A write to one block's shell reaches no other block, mounted or later.
		p1.style.setProperty("color", "red");
		inline.setAttribute("data-host-mark", "");
		expect(p2.getAttribute("style")).toBe("unicode-bidi: isolate; white-space: pre-wrap;");
		expect(p2.hasAttribute("data-host-mark")).toBe(false);
		editor.apply(
			[
				{ type: "insert-block", blockId: "p3", blockType: "paragraph", props: {}, position: "last" },
				{ type: "splice-text", blockId: "p3", from: 0, to: 0, insert: "p3" },
			],
			{ origin: "system" },
		);
		const p3 = block("p3");
		expect(attributes(p3).slice(0, 6)).toEqual([
			[DATA_ATTRS.editorBlock, ""],
			[DATA_ATTRS.blockId, "p3"],
			["tabindex", "-1"],
			[DATA_ATTRS.inlineContent, ""],
			[DATA_ATTRS.fieldEditorSurface, ""],
			["style", "unicode-bidi: isolate; white-space: pre-wrap;"],
		]);
		expect(p3.hasAttribute("data-host-mark")).toBe(false);
	});
});

describe("HOST9: the vanilla document tree's expanded blocks host", () => {
	it("is marked as this editor's field surface while expanded, as the React and Vue hosts mark it", () => {
		const { root, blocksHost, setMode } = mountTree();
		expect(blocksHost.hasAttribute(DATA_ATTRS.fieldEditorSurface)).toBe(false);

		setMode("expanded");
		blocksHost.setAttribute("contenteditable", "true");
		expect(blocksHost.hasAttribute(DATA_ATTRS.fieldEditorSurface)).toBe(true);
		expect(blocksHost.hasAttribute(DATA_ATTRS.fieldEditorActiveSurface)).toBe(true);
		expect(blocksHost.getAttribute("role")).toBe("textbox");
		expect(blocksHost.getAttribute("aria-multiline")).toBe("true");
		// HOST9: the expanded host is this editor's own field, never a
		// foreign text control.
		expect(isForeignNativeTextEntryTarget(blocksHost, root)).toBe(false);
	});

	it("drops the marks when the selection leaves the expanded surface", () => {
		const { blocksHost, setMode } = mountTree();
		setMode("expanded");
		setMode("single");
		expect(blocksHost.hasAttribute(DATA_ATTRS.fieldEditorSurface)).toBe(false);
		expect(blocksHost.hasAttribute(DATA_ATTRS.fieldEditorActiveSurface)).toBe(false);
		expect(blocksHost.hasAttribute("role")).toBe(false);
	});

	it("unsubscribes from the surface on destroy", () => {
		const { surfaceListeners, tree } = mountTree();
		expect(surfaceListeners.size).toBe(1);
		tree.destroy();
		expect(surfaceListeners.size).toBe(0);
	});
});

describe("SCALE4: a notifier without unsubscribeBlock", () => {
	it("is unsubscribed through the subscribeBlock handles it returned", () => {
		const editor = createEditor({ schema: defaultSchema });
		editor.apply(
			[
				{ type: "insert-block", blockId: "p1", blockType: "paragraph", props: {}, position: "last" },
				{ type: "insert-block", blockId: "p2", blockType: "paragraph", props: {}, position: "last" },
			],
			{ origin: "system" },
		);
		const notifier = createBlockNotifier(editor);
		const live = new Set<string>();
		// The host's own notifier: everything but `unsubscribeBlock`.
		const hostNotifier = new Proxy(notifier, {
			get(target, key, receiver) {
				if (key === "unsubscribeBlock") return undefined;
				if (key === "subscribeBlock") {
					return (blockId: string, onChange: (blockId: string) => void) => {
						const unsubscribe = target.subscribeBlock(blockId, onChange);
						live.add(blockId);
						return () => {
							live.delete(blockId);
							unsubscribe();
						};
					};
				}
				const value = Reflect.get(target, key, receiver);
				return typeof value === "function" ? value.bind(target) : value;
			},
		});
		const root = document.createElement("div");
		root.setAttribute(DATA_ATTRS.editorRoot, "");
		document.body.append(root);
		const tree = createDocumentTree(
			editor,
			{ blockNotifier: hostNotifier, ackBlockMounted: () => {} } as never,
			root,
		);
		const ids = [...editor.blocks()].map((block) => block.id);
		expect([...live].sort()).toEqual([...ids].sort());

		editor.apply([{ type: "delete-block", blockId: "p1" }], { origin: "system" });
		expect(live.has("p1")).toBe(false);
		expect(live.has("p2")).toBe(true);

		tree.destroy();
		expect(live.size).toBe(0);
		expect(notifier.diagnostics.blockSubscribers).toBe(0);
		editor.destroy();
	});

	it("re-renders a block when the host notifier calls onChange without the block id", () => {
		const editor = createEditor({ schema: defaultSchema });
		editor.apply(
			[
				{ type: "insert-block", blockId: "p1", blockType: "paragraph", props: {}, position: "last" },
				{ type: "splice-text", blockId: "p1", from: 0, to: 0, insert: "old" },
			],
			{ origin: "system" },
		);
		const notifier = createBlockNotifier(editor);
		// A host notifier written against the older `onChange: () => void`.
		const hostNotifier = new Proxy(notifier, {
			get(target, key, receiver) {
				if (key === "unsubscribeBlock") return undefined;
				if (key === "subscribeBlock") {
					return (blockId: string, onChange: () => void) =>
						target.subscribeBlock(blockId, () => onChange());
				}
				const value = Reflect.get(target, key, receiver);
				return typeof value === "function" ? value.bind(target) : value;
			},
		});
		const root = document.createElement("div");
		root.setAttribute(DATA_ATTRS.editorRoot, "");
		document.body.append(root);
		const tree = createDocumentTree(
			editor,
			{ blockNotifier: hostNotifier, ackBlockMounted: () => {} } as never,
			root,
		);

		editor.apply([{ type: "splice-text", blockId: "p1", from: 0, to: 3, insert: "new" }], { origin: "user" });
		expect(root.querySelector('[data-block-id="p1"]')?.textContent).toContain("new");

		tree.destroy();
		editor.destroy();
	});
});
