import { requireNativeView } from "expo";
import { useMemo, type Ref } from "react";
import {
	processColor,
	type NativeSyntheticEvent,
	type StyleProp,
	type ViewStyle,
} from "react-native";

import type { NativeInput, NativeSnapshot } from "./nativeSurface";
import type { PenEditorProps, ViewMethods } from "./PenEditor";

interface NativeViewProps {
	ref: Ref<ViewMethods>;
	editorLabel?: string;
	autoFocus?: boolean;
	placeholder?: string;
	style?: StyleProp<ViewStyle>;
	snapshot: string;
	onPenInput: (event: NativeSyntheticEvent<NativeInput>) => void;
	onRendered: (event: NativeSyntheticEvent<{ revision: number }>) => void;
	onPenFocus: () => void;
	onPenBlur: () => void;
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

type Props = Omit<NativeViewProps, "snapshot"> &
	Pick<PenEditorProps, "textStyle" | "resolveColor"> & {
		snapshot: NativeSnapshot;
	};

export default function NativeEditor({
	snapshot,
	textStyle,
	resolveColor,
	...props
}: Props) {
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
				runs,
				textStyle: textStyle && {
					...textStyle,
					color: hex(textStyle.color),
					linkColor: hex(textStyle.linkColor),
					placeholderColor: hex(textStyle.placeholderColor),
				},
			}),
		[snapshot, runs, textStyle],
	);
	return <View {...props} snapshot={frame} />;
}
