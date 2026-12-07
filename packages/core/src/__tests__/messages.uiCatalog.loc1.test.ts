import { defaultSchema } from "./fixtures/testSchema";
import {
	CORE_MESSAGE_CATALOG,
	UI_MESSAGE_CATALOG,
	type DiagnosticEvent,
} from "@input/pen-types";
import { defineExtension } from "@input/pen-core";
import { describe, expect, it } from "vitest";

import { createHeadlessEditor } from "../editor/editor";
import { messagesFacet } from "../facets/i18nFacets";
import {
	resolveEditorMessage,
	resolveEditorMessageWithFallback,
} from "../i18n/resolveEditorMessage";

describe("core and UI message catalogs (LOC1)", () => {
	it("LOC1: messagesFacet starts from the core catalog only", () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		const catalog = editor.facet(messagesFacet);
		expect(catalog["pen.selection.blocksSelected"]).toEqual(
			CORE_MESSAGE_CATALOG["pen.selection.blocksSelected"],
		);
		expect(catalog["pen.ai.review.accept"]).toBeUndefined();
		expect(catalog["pen.table.addRow"]).toBeUndefined();
		editor.destroy();
	});

	it("LOC1: a UI key resolves through the fallback a rendering package passes", () => {
		const editor = createHeadlessEditor({ schema: defaultSchema });
		const diagnostics: DiagnosticEvent[] = [];
		editor.on("diagnostic", (event) => diagnostics.push(event));

		expect(
			resolveEditorMessageWithFallback(
				editor,
				UI_MESSAGE_CATALOG,
				"pen.ai.review.accept",
			),
		).toBe("Accept");
		expect(diagnostics).toEqual([]);

		expect(resolveEditorMessage(editor, "pen.ai.review.accept")).toBe("");
		expect(diagnostics.map((event) => event.code)).toEqual([
			"message-missing",
		]);
		editor.destroy();
	});

	it("LOC1: a host or extension override beats the UI fallback", () => {
		const editor = createHeadlessEditor({
			schema: defaultSchema,
			extensions: [
				defineExtension({
					name: "copy",
					facets: [messagesFacet.of({ "pen.table.addRow": "Zeile" })],
				}),
			],
		});
		expect(
			resolveEditorMessageWithFallback(
				editor,
				UI_MESSAGE_CATALOG,
				"pen.table.addRow",
			),
		).toBe("Zeile");
		editor.destroy();
	});
});
