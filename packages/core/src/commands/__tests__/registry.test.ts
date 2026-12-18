import type { CommandResult, DocumentOp, Editor } from "@input/pen-types";
import { describe, expect, it, vi } from "vitest";

import { commandsFacet } from "../../facets/coreFacets";
import { defineExtension } from "../../schema/defineExtension";
import {
	commandHandler,
	createCommandRegistry,
	defineCommand,
	splitBlock,
} from "..";
import {
	caretOf,
	createCommandEditor,
	createCommandHarness,
	liveRegistry,
} from "./fixture";

function insertAt(blockId: string, offset: number, text: string): DocumentOp {
	return {
		type: "splice-text",
		blockId,
		from: offset,
		to: offset,
		insert: text,
	};
}

function headingOnlySplitOverride(editor: Editor): CommandResult | false {
	const selection = editor.selection;
	if (!selection || selection.type !== "text") {
		return false;
	}
	const block = editor.getBlock(selection.focus.blockId);
	if (!block || block.type !== "heading") {
		return false;
	}
	return {
		ops: [insertAt(block.id, selection.focus.offset, "|")],
	};
}

function blockIds(editor: Editor): string[] {
	return [...editor.documentState.blockOrder];
}

describe("command registry dispatch", () => {
	it("D1 / SM2 shares the editor's registry with a separately bundled consumer", async () => {
		const editor = createCommandEditor([{ id: "p", type: "paragraph" }]);
		try {
			const registry = liveRegistry(editor);
			vi.resetModules();
			const consumer = await import("../install");
			expect(consumer.getCommandRegistry(editor)).toBe(registry);
			expect(
				consumer.getCommandRegistry(registry.probe()),
			).toBeUndefined();
		} finally {
			await editor.destroy();
		}
	});

	it.each([true, false])(
		"D1/D2 isolates a throwing provider and avoids a second effect (writes = %s)",
		(writes) => {
			const ping = defineCommand("test.ping");
			const editor = createCommandEditor(
				[{ id: "p", type: "paragraph" }],
				[
					defineExtension({
						name: "host",
						facets: [
							commandHandler(
								ping,
								(current) => {
									if (writes)
										current.apply([insertAt("p", 0, "X")]);
									throw new Error("host command failed");
								},
								"high",
							),
							commandHandler(ping, () => ({
								ops: [insertAt("p", 0, "Y")],
							})),
						],
					}),
				],
			);
			const registry = liveRegistry(editor);
			expect(registry.canDispatch(ping, undefined)).toBe(true);
			expect(editor.getBlock("p")?.textContent()).toBe("");
			expect(registry.dispatch(ping, undefined)).toBe(true);
			expect(editor.getBlock("p")?.textContent()).toBe(
				writes ? "X" : "Y",
			);
			expect(registry.diagnostics).toMatchObject([
				{ code: "PEN_EXT_008", command: ping.name },
				{ code: "PEN_EXT_008", command: ping.name },
			]);
			editor.destroy();
		},
	);

	it("D1: an installed registry reads computed command providers after selection settles", () => {
		const ping = defineCommand("test.ping");
		const editor = createCommandEditor(
			[{ id: "p", type: "paragraph", text: "hello" }],
			[
				defineExtension({
					name: "host",
					facets: [
						commandsFacet.compute(["selection"], (source) => {
							const enabled = source.selection?.type === "text";
							return { command: ping, handler: () => enabled };
						}),
					],
				}),
			],
		);
		const registry = liveRegistry(editor);
		editor.selectBlock("p");
		expect(registry.canDispatch(ping, undefined)).toBe(false);
		expect(registry.dispatch(ping, undefined)).toBe(false);
		editor.selectText("p", 0, 0);
		expect(registry.canDispatch(ping, undefined)).toBe(true);
		expect(registry.dispatch(ping, undefined)).toBe(true);
		editor.destroy();
	});

	it("D1: standalone registries order commandsFacet and commandHandler providers together", () => {
		const ping = defineCommand("test.ping");
		const seen: string[] = [];
		const registry = createCommandRegistry({
			providers: [
				commandHandler(ping, () => {
					seen.push("default");
					return true;
				}),
				commandsFacet.of(
					{
						command: ping,
						handler: () => {
							seen.push("high");
							return false;
						},
					},
					"high",
				),
			],
		});
		expect(registry.dispatch(ping, undefined)).toBe(true);
		expect(seen).toEqual(["high", "default"]);
	});

	it("D5: a high handler overrides pen.splitBlock in one block type and leaves the default elsewhere", () => {
		const editor = createCommandEditor([
			{ id: "h", type: "heading", text: "Title", props: { level: 2 } },
			{ id: "p", type: "paragraph", text: "Hello" },
		]);
		const registry = createCommandHarness(editor, [
			commandHandler(splitBlock, headingOnlySplitOverride, "high"),
		]);

		editor.selectText("h", 5, 5);
		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("h")?.textContent()).toBe("Title|");
		expect(blockIds(editor)).toEqual(["h", "p"]);

		editor.selectText("p", 2, 2);
		expect(registry.dispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("p")?.textContent()).toBe("He");
		const next = caretOf(editor);
		expect(next.offset).toBe(0);
		expect(next.blockId).not.toBe("p");
		expect(editor.getBlock(next.blockId)?.type).toBe("paragraph");
		expect(editor.getBlock(next.blockId)?.textContent()).toBe("llo");
		expect(editor.getBlock("h")?.textContent()).toBe("Title|");
		editor.destroy();
	});

	it("D1: a highest miss falls through so the next handler's document effect lands", () => {
		const ping = defineCommand("test.ping");
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hi" },
		]);
		const seen: string[] = [];
		const registry = createCommandRegistry({
			editor,
			providers: [
				commandHandler(
					ping,
					() => {
						seen.push("highest");
						return false;
					},
					"highest",
				),
				commandHandler(ping, () => {
					seen.push("default");
					return {
						ops: [insertAt("a", 2, "DEFAULT")],
					};
				}),
			],
			apply: (ops, options) => {
				editor.apply(ops, options);
			},
		});

		expect(registry.dispatch(ping, undefined)).toBe(true);
		expect(seen).toEqual(["highest", "default"]);
		expect(editor.getBlock("a")?.textContent()).toBe("hiDEFAULT");
		editor.destroy();
	});

	it("D1: a handled result stops later handlers so their ops never land", () => {
		const ping = defineCommand("test.ping");
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hi" },
		]);
		const seen: string[] = [];
		const registry = createCommandRegistry({
			editor,
			providers: [
				commandHandler(
					ping,
					() => {
						seen.push("highest");
						return {
							ops: [insertAt("a", 2, "HIGHEST")],
						};
					},
					"highest",
				),
				commandHandler(ping, () => {
					seen.push("default");
					return {
						ops: [insertAt("a", 2, "DEFAULT")],
					};
				}),
			],
			apply: (ops, options) => {
				editor.apply(ops, options);
			},
		});

		expect(registry.dispatch(ping, undefined)).toBe(true);
		expect(seen).toEqual(["highest"]);
		expect(editor.getBlock("a")?.textContent()).toBe("hiHIGHEST");
		editor.destroy();
	});

	it("D1: handlers run highest-to-lowest and stop at the first non-miss", () => {
		const ping = defineCommand("test.ping");
		const seen: string[] = [];
		const miss = (label: string) => () => {
			seen.push(label);
			return false as const;
		};
		const registry = createCommandRegistry({
			providers: [
				commandHandler(ping, miss("lowest"), "lowest"),
				commandHandler(ping, miss("default"), "default"),
				commandHandler(ping, miss("high"), "high"),
				commandHandler(
					ping,
					() => {
						seen.push("low");
						return true;
					},
					"low",
				),
				commandHandler(ping, miss("highest"), "highest"),
			],
		});

		expect(registry.dispatch(ping, undefined)).toBe(true);
		expect(seen).toEqual(["highest", "high", "default", "low"]);
	});

	it("D1: same-precedence handlers keep registration order and fall through on miss", () => {
		const ping = defineCommand("test.ping");
		const seen: string[] = [];
		const registry = createCommandRegistry({
			providers: [
				commandHandler(ping, () => {
					seen.push("first");
					return false;
				}),
				commandHandler(ping, () => {
					seen.push("second");
					return true;
				}),
				commandHandler(ping, () => {
					seen.push("third");
					return true;
				}),
			],
		});

		expect(registry.dispatch(ping, undefined)).toBe(true);
		expect(seen).toEqual(["first", "second"]);
	});

	it("D1: dispatch and canDispatch are false when every handler misses", () => {
		const ping = defineCommand("test.ping");
		const other = defineCommand("test.other");
		const registry = createCommandRegistry({
			providers: [
				commandHandler(ping, () => false, "highest"),
				commandHandler(ping, () => false),
				commandHandler(other, () => true, "highest"),
			],
		});

		expect(registry.dispatch(ping, undefined)).toBe(false);
		expect(registry.canDispatch(ping, undefined)).toBe(false);
		expect(registry.dispatch(other, undefined)).toBe(true);
	});
});

describe("command registry probe", () => {
	it("D2 / D4: selection helpers commit through dispatch and stay inert during probes", () => {
		const edit = defineCommand("test.replace");
		const editor = createCommandEditor(
			[{ id: "p", type: "paragraph", text: "hello" }],
			[
				defineExtension({
					name: "host-replacement",
					facets: [
						commandHandler(edit, (current) => {
							current.selectText("p", 1, 4);
							current.replaceSelection("i");
							return true;
						}),
					],
				}),
			],
		);
		const registry = liveRegistry(editor);
		const before = editor.selection;
		expect(registry.canDispatch(edit, undefined)).toBe(true);
		expect(editor.getBlock("p")?.textContent()).toBe("hello");
		expect(editor.selection).toEqual(before);
		expect(
			registry.dispatch(edit, undefined, {
				fromKeymap: true,
				origin: "ai",
			}),
		).toBe(true);
		expect(editor.getBlock("p")?.textContent()).toBe("hio");
		expect(registry.recordedApplies).toHaveLength(1);
		expect(registry.recordedApplies[0]?.options?.origin).toMatchObject({
			type: "ai",
			intent: "test.replace",
		});
		expect(registry.recordedSelections.map(({ origin }) => origin)).toEqual(
			["keyboard", "keyboard"],
		);
		expect(editor.selection).toMatchObject({
			focus: { blockId: "p", offset: 2 },
		});
		editor.destroy();
	});

	it("D4: probe apply and selection writes are swallowed on a live document", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		editor.selectText("a", 2, 2);
		const registry = createCommandHarness(editor);
		const probe = registry.probe();
		const beforeSelection = editor.selection;

		expect(probe.documentState).toBe(editor.documentState);
		expect(probe.getBlock("a")?.textContent()).toBe("hello");

		probe.apply([insertAt("a", 2, "XXX")], { origin: "user" });
		probe.setSelection({ type: "block", blockIds: ["a"] });
		probe.selectText("a", 0, 5);
		probe.selectTextRange(
			{ blockId: "a", offset: 0 },
			{ blockId: "a", offset: 5 },
		);
		probe.selectBlocks(["a"]);
		probe.replaceSelection("YYY");
		probe.deleteSelection();

		expect(editor.getBlock("a")?.textContent()).toBe("hello");
		expect(editor.selection).toEqual(beforeSelection);
		expect(editor.documentState).toBe(probe.documentState);
		expect(registry.recordedApplies).toEqual([]);
		expect(registry.recordedSelections).toEqual([]);
		editor.destroy();
	});

	it("D4: canDispatch swallows a handler that applies and writes selection", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		editor.selectText("a", 2, 2);
		const beforeSelection = editor.selection;
		const ping = defineCommand("test.hostile");
		const registry = createCommandRegistry({
			editor,
			providers: [
				commandHandler(ping, (probeEditor) => {
					probeEditor.apply([insertAt("a", 0, "NOPE")], {
						origin: "user",
					});
					probeEditor.selectText("a", 0, 4);
					probeEditor.setSelection({
						type: "block",
						blockIds: ["a"],
					});
					return true;
				}),
			],
			apply: (ops, options) => {
				editor.apply(ops, options);
			},
			setSelection: (selection) => {
				editor.setSelection(selection);
			},
		});

		expect(registry.canDispatch(ping, undefined)).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("hello");
		expect(editor.selection).toEqual(beforeSelection);
		expect(registry.recordedApplies).toEqual([]);
		expect(registry.recordedSelections).toEqual([]);
		editor.destroy();
	});

	it("D4: canDispatch is true when a later handler would handle after an earlier miss", () => {
		const editor = createCommandEditor([
			{ id: "a", type: "paragraph", text: "hello" },
		]);
		const registry = createCommandHarness(editor, [
			commandHandler(splitBlock, () => false, "highest"),
		]);
		editor.selectText("a", 2, 2);

		expect(registry.canDispatch(splitBlock, undefined)).toBe(true);
		expect(editor.getBlock("a")?.textContent()).toBe("hello");
		expect(blockIds(editor)).toEqual(["a"]);
		editor.destroy();
	});
});
