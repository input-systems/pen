// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { PenEditor } from "../PenEditor";
import { open } from "./surface.testHelpers";

const view = vi.hoisted(() =>
	vi.fn<({ onPenFocus }: { onPenFocus: () => void }) => null>(() => null),
);
vi.mock("../NativeEditor", () => ({ default: view }));

it("COL7: reports focus on mount, editor replacement and unmount without a native blur", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const first = await open();
	const second = await open();
	const root = createRoot(document.createElement("div"));
	const initial = vi.fn();
	const next = vi.fn();
	first.editor.on("focusWithinChange", initial);
	second.editor.on("focusWithinChange", next);
	const mount = async (editor: typeof first.editor) => {
		await act(async () => {
			root.render(createElement(PenEditor, { editor }));
			await vi.dynamicImportSettled();
		});
	};
	try {
		await mount(first.editor);
		expect(initial).toHaveBeenLastCalledWith(false);
		view.mock.lastCall![0].onPenFocus();
		expect(initial).toHaveBeenLastCalledWith(true);

		await mount(second.editor);
		expect(initial).toHaveBeenLastCalledWith(false);
		expect(next).toHaveBeenLastCalledWith(false);
		view.mock.lastCall![0].onPenFocus();
		expect(next).toHaveBeenLastCalledWith(true);
	} finally {
		await act(async () => root.unmount());
		vi.unstubAllGlobals();
	}
	expect(next).toHaveBeenLastCalledWith(false);
});
