import type { Editor } from "@input/pen-types";
import {
	lazy,
	Suspense,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useSyncExternalStore,
	type Ref,
} from "react";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

import type { PenFormat, PenFormatState } from "./formatting";
import { createNativeSurface, type NativeInput } from "./nativeSurface";

/** Imperative controls for the mounted editor. Await flush before serializing or closing the document. */
export interface PenEditorRef {
	focus(): void;
	/** Resolves to true when the flushed frame shows another writer's change the view had not rendered when flush was called. */
	flush(): Promise<boolean>;
	blur(): void;
	toggleFormat(key: PenFormat): void;
	setLink(url: string | null): void;
}

/** Supply a ready Pen editor. The host owns its lifetime and any surrounding toolbar. */
export interface PenEditorProps {
	editor: Editor;
	/** Checked when each input, format or flush arrives. Defaults to accepting edits. */
	canEdit?: () => boolean;
	ref?: Ref<PenEditorRef>;
	accessibilityLabel?: string;
	autoFocus?: boolean;
	placeholder?: string;
	style?: StyleProp<ViewStyle>;
	onFormatChange?: (format: PenFormatState) => void;
	onFocus?: () => void;
	onBlur?: () => void;
}

// the view's flush commits marked text and returns the last input sequence
type ViewMethods = Pick<PenEditorRef, "focus" | "blur"> & {
	flush(): Promise<number>;
};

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

// expo loads on the first native render, so the entry imports in Node (HOST2)
const EditorView = lazy(async () => {
	const { requireNativeView } = await import("expo");
	return { default: requireNativeView<NativeViewProps>("PenEditor") };
});

/** Render a native iOS text view connected to the supplied editor through Expo. */
export function PenEditor({
	editor,
	canEdit,
	ref,
	autoFocus,
	accessibilityLabel,
	onFormatChange,
	onFocus,
	onBlur,
	...props
}: PenEditorProps) {
	const view = useRef<ViewMethods>(null);
	const focusOnMount = useRef(autoFocus);
	const latestCanEdit = useRef(canEdit);
	useLayoutEffect(() => {
		latestCanEdit.current = canEdit;
	});
	// one surface per editor; a new surface restarts the input sequence, so the view remounts with it
	const surface = useMemo(
		() =>
			createNativeSurface(
				editor,
				() => latestCanEdit.current?.() ?? true,
			),
		[editor],
	);
	const snapshot = useSyncExternalStore(
		surface.subscribe,
		surface.getSnapshot,
	);
	const frame = useMemo(
		() => JSON.stringify(snapshot.native),
		[snapshot.native],
	);

	useImperativeHandle(
		ref,
		() => ({
			async flush() {
				if (!view.current)
					throw new Error("Cannot flush a detached Pen editor");
				return surface.flush(view.current.flush());
			},
			focus: () => view.current?.focus(),
			blur: () => view.current?.blur(),
			toggleFormat: surface.toggleFormat,
			setLink: surface.setLink,
		}),
		[surface],
	);

	useEffect(() => {
		onFormatChange?.(snapshot.format);
	}, [onFormatChange, snapshot.format]);

	return (
		<Suspense fallback={null}>
			<EditorView
				key={editor.internals.viewId}
				{...props}
				ref={view}
				autoFocus={focusOnMount.current}
				editorLabel={accessibilityLabel}
				snapshot={frame}
				onPenInput={({ nativeEvent }) => surface.receive(nativeEvent)}
				onRendered={({ nativeEvent }) =>
					surface.rendered(nativeEvent.revision)
				}
				onPenFocus={() => {
					editor.internals.emit("focusWithinChange", true);
					onFocus?.();
				}}
				onPenBlur={() => {
					editor.internals.emit("focusWithinChange", false);
					onBlur?.();
				}}
			/>
		</Suspense>
	);
}
