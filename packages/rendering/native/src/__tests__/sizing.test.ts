// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import NativeEditor from "../NativeEditor";
import { open } from "./surface.testHelpers";

interface ViewProps {
	style: unknown;
	onContentHeightChange: (event: { nativeEvent: { height: number } }) => void;
}

const view = vi.hoisted(() => vi.fn<(props: ViewProps) => null>(() => null));
vi.mock("expo", () => ({ requireNativeView: () => view }));
vi.mock("react-native", () => ({ processColor: vi.fn() }));

it("API6: only an embedded editor overrides the host height", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const { native } = await open();
	const root = createRoot(document.createElement("div"));
	const style = { height: 120, minHeight: 44 };
	const measuredHeight = 600;
	const staleHeight = 800;
	const props = () => view.mock.lastCall![0];
	const render = async (scrollEnabled?: boolean) => {
		await act(() => {
			root.render(
				createElement(NativeEditor, {
					ref: null,
					acceptsImages: false,
					onImagePreviewError: () => {},
					onImageImportChange: () => {},
					snapshot: native(),
					scrollEnabled,
					style,
					onPenInput: vi.fn(),
					onRendered: vi.fn(),
					onPenFocus: vi.fn(),
					onPenBlur: vi.fn(),
				}),
			);
		});
	};
	try {
		await render();
		expect(props().style).toBe(style);
		await render(false);
		const measure = props().onContentHeightChange;
		await act(() => measure({ nativeEvent: { height: measuredHeight } }));
		expect(props().style).toEqual([style, { height: measuredHeight }]);
		await render(true);
		expect(props().style).toBe(style);
		await act(() => measure({ nativeEvent: { height: staleHeight } }));
		expect(props().style).toBe(style);
	} finally {
		await act(async () => root.unmount());
		vi.unstubAllGlobals();
	}
});
