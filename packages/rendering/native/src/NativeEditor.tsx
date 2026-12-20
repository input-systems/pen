import { generateId } from "@input/pen-types";
import { requireNativeView } from "expo";
import { useMemo, useState, type Ref } from "react";
import { processColor, type NativeSyntheticEvent } from "react-native";

import type { NativeInput, NativeSnapshot } from "./nativeSurface";
import type { PenEditorProps, ViewMethods } from "./PenEditor";

interface NativeViewProps extends Pick<
	PenEditorProps,
	"autoFocus" | "placeholder" | "scrollEnabled" | "style"
> {
	ref: Ref<ViewMethods>;
	editorLabel?: string;
	snapshot: string;
	acceptsImages: boolean;
	onImageImportChange: (
		event: NativeSyntheticEvent<{ loading: boolean }>,
	) => void;
	onImagePreviewError: (
		event: NativeSyntheticEvent<{ id: string; uri: string }>,
	) => void;
	onPenInput: (event: NativeSyntheticEvent<NativeInput>) => void;
	onRendered: (event: NativeSyntheticEvent<{ revision: number }>) => void;
	onPenFocus: () => void;
	onPenBlur: () => void;
	onContentHeightChange: (
		event: NativeSyntheticEvent<{ height: number }>,
	) => void;
}

const View = requireNativeView<NativeViewProps>("PenEditor");

// convert React Native ARGB into the same CSS hex form as a standalone snapshot
function hex(value?: string) {
	if (!value) return;
	const color = processColor(value);
	if (typeof color !== "number") return;
	const argb = (color >>> 0).toString(16).padStart(8, "0");
	return "#" + argb.slice(2) + argb.slice(0, 2);
}

type Props = Omit<NativeViewProps, "snapshot" | "onContentHeightChange"> &
	Pick<
		PenEditorProps,
		"textStyle" | "resolveColor" | "assets" | "clipboardScope"
	> & {
		snapshot: NativeSnapshot;
	};

// Only an opaque ID crosses the native bridge. The host owns the lifetime of the scope.
const clipboardScopes = new WeakMap<object, string>();
function clipboardScopeId(scope?: object) {
	if (!scope) return;
	let id = clipboardScopes.get(scope);
	if (!id) {
		id = generateId();
		clipboardScopes.set(scope, id);
	}
	return id;
}

export default function NativeEditor({
	snapshot,
	clipboardScope,
	textStyle,
	resolveColor,
	assets,
	scrollEnabled,
	style,
	...props
}: Props) {
	const [height, setHeight] = useState<number>();
	const runs = useMemo(() => {
		function color(
			value: string | undefined,
			mark: "textColor" | "backgroundColor",
		) {
			if (value)
				return hex(resolveColor ? resolveColor(value, mark) : value);
		}
		return snapshot.runs.map((run) =>
			run.textColor || run.backgroundColor
				? {
						...run,
						textColor: color(run.textColor, "textColor"),
						backgroundColor: color(
							run.backgroundColor,
							"backgroundColor",
						),
					}
				: run,
		);
	}, [snapshot.runs, resolveColor]);
	const frame = useMemo(
		() =>
			JSON.stringify({
				...snapshot,
				clipboardScope: clipboardScopeId(clipboardScope),
				images: snapshot.images.map(({ src, ...image }) => ({
					...image,
					uri: assets?.preview?.(src),
				})),
				runs,
				textStyle: textStyle && {
					...textStyle,
					color: hex(textStyle.color),
					linkColor: hex(textStyle.linkColor),
					placeholderColor: hex(textStyle.placeholderColor),
				},
			}),
		[snapshot, runs, textStyle, assets, clipboardScope],
	);

	return (
		<View
			{...props}
			snapshot={frame}
			scrollEnabled={scrollEnabled}
			onContentHeightChange={({ nativeEvent }) =>
				setHeight(nativeEvent.height)
			}
			style={
				scrollEnabled === false && height !== undefined
					? [style, { height }]
					: style
			}
		/>
	);
}
