import type { DiagnosticEvent } from "@input/pen-types";
import type * as Y from "yjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHeadlessEditor } from "../index";
import { defaultSchema } from "./fixtures/testSchema";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("apply: a failed deferred root-insert write is non-fatal and reported as its own (SCALE2)", () => {
	it("SCALE2: the failure is one diagnostic, apply does not throw, and the op after the run still applies", () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		const first = editor.firstBlock()!.id;
		const { adapter, crdtDoc } = editor.internals;
		const blockOrder = adapter.raw<Y.Doc>(crdtDoc).getArray<string>("blockOrder");
		vi.spyOn(blockOrder, "insert").mockImplementationOnce(() => {
			throw new Error("write failed");
		});
		const diagnostics: DiagnosticEvent[] = [];
		const unsubscribe = editor.on("diagnostic", (event) => diagnostics.push(event));

		expect(() =>
			editor.apply(
				[
					{ type: "insert-block", blockId: "a", blockType: "paragraph", props: {}, position: "last" },
					{ type: "insert-block", blockId: "b", blockType: "paragraph", props: {}, position: { after: "a" } },
					{ type: "set-props", blockId: first, props: { textAlign: "center" } },
				],
				{ origin: "user" },
			),
		).not.toThrow();

		const failures = diagnostics.filter((event) => /could not place 2 inserted root block/.test(event.message));
		expect(failures).toHaveLength(1);
		expect(diagnostics.some((event) => "op" in event && (event as { op?: { type?: string } }).op?.type === "set-props")).toBe(false);
		unsubscribe();
		editor.destroy();
	});

	it("SCALE2: a root insert that starts a new run is not blamed for the previous run's failed write, and is placed", () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		const first = editor.firstBlock()!.id;
		const { adapter, crdtDoc } = editor.internals;
		const blockOrder = adapter.raw<Y.Doc>(crdtDoc).getArray<string>("blockOrder");
		vi.spyOn(blockOrder, "insert").mockImplementationOnce(() => {
			throw new Error("write failed");
		});
		const diagnostics: DiagnosticEvent[] = [];
		const unsubscribe = editor.on("diagnostic", (event) => diagnostics.push(event));

		editor.apply(
			[
				{ type: "insert-block", blockId: "a", blockType: "paragraph", props: {}, position: "last" },
				{ type: "insert-block", blockId: "c", blockType: "paragraph", props: {}, position: { before: first } },
			],
			{ origin: "user" },
		);

		expect(diagnostics.filter((event) => /could not place 1 inserted root block/.test(event.message))).toHaveLength(1);
		expect(diagnostics.some((event) => (event as { op?: { blockId?: string } }).op?.blockId === "c")).toBe(false);
		expect(editor.documentState.blockOrder).toContain("c");
		unsubscribe();
		editor.destroy();
	});
});
