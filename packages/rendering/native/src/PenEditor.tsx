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
import type { StyleProp, ViewStyle } from "react-native";

import type { PenFormat, PenFormatState } from "./formatting";
import type { NativeAssetProvider } from "./images";
import { createNativeSurface } from "./nativeSurface";

/** Imperative controls for the mounted editor. Await flush before serializing or closing the document. */
export interface PenEditorRef {
	focus(): void;
	pickImages(): void;
	cancelImageImport(): void;
	/** Resolves to true when the flushed frame shows another writer's change the view had not rendered when flush was called. */
	flush(): Promise<boolean>;
	blur(): void;
	toggleFormat(key: PenFormat): void;
	setLink(url: string | null): void;
	setColor(key: "textColor" | "backgroundColor", color: string | null): void;
	setAlignment(alignment: "left" | "center" | "right"): void;
	indent(direction: "indent" | "outdent"): void;
}

/** Host defaults for the native text view. Dimensions are in points. Document marks take precedence. */
export interface PenTextStyle {
	fontFamily?: string;
	fontSize?: number;
	lineSpacing?: number;
	paragraphSpacing?: number;
	listIndent?: number;
	color?: string;
	linkColor?: string;
	placeholderColor?: string;
}

/** Supply a ready Pen editor. The host owns its lifetime and any surrounding toolbar. */
export interface PenEditorProps {
	editor: Editor;
	/** Share one opaque object across editors in a session. Only that session can paste private inline data. */
	clipboardScope?: object;
	/** Upload returns a durable ref. Only preview() can supply a local file URL to UIKit. */
	assets?: NativeAssetProvider;
	onImageImportError?: () => void;
	/** Reports pending picker and paste work. Typing remains available. */
	onImageImportChange?: (loading: boolean) => void;
	/** The host may supply a fresh file for a preview that could not be decoded. */
	onImagePreviewError?: (src: string) => void;
	textStyle?: PenTextStyle;
	/** Translate document palette names to CSS colors before rendering. */
	resolveColor?: (
		value: string,
		mark: "textColor" | "backgroundColor",
	) => string | undefined;
	/** Checked when each input, format or flush arrives. Defaults to accepting edits. */
	canEdit?: () => boolean;
	ref?: Ref<PenEditorRef>;
	accessibilityLabel?: string;
	autoFocus?: boolean;
	placeholder?: string;
	/** Defaults to true. Set false inside a ScrollView to grow with the text and reveal the caret in the parent. */
	scrollEnabled?: boolean;
	style?: StyleProp<ViewStyle>;
	onFormatChange?: (format: PenFormatState) => void;
	onFocus?: () => void;
	onBlur?: () => void;
}

// the view's flush commits marked text and returns the last input sequence
export type ViewMethods = Pick<
	PenEditorRef,
	"focus" | "blur" | "pickImages" | "cancelImageImport"
> & {
	flush(): Promise<number>;
};

// Load Expo and React Native only on the first render (HOST2).
const EditorView = lazy(() => import("./NativeEditor"));

/** Render a native iOS text view connected to the supplied editor through Expo. */
export function PenEditor({
	editor,
	canEdit,
	ref,
	autoFocus,
	accessibilityLabel,
	onFormatChange,
	assets,
	onImageImportError,
	onImageImportChange,
	onImagePreviewError,
	onFocus,
	onBlur,
	...props
}: PenEditorProps) {
	const view = useRef<ViewMethods>(null);
	const focusOnMount = useRef(autoFocus);
	const focused = useRef(false);
	useLayoutEffect(() => {
		editor.internals.emit("focusWithinChange", false);
		return () => {
			// UIKit can remove a focused view without sending a blur (COL7).
			if (focused.current)
				editor.internals.emit("focusWithinChange", false);
			focused.current = false;
		};
	}, [editor]);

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

	useImperativeHandle(
		ref,
		() => ({
			async flush() {
				if (!view.current)
					throw new Error("Cannot flush a detached Pen editor");
				return surface.flush(view.current.flush());
			},
			focus: () => view.current?.focus(),
			pickImages: () => view.current?.pickImages(),
			cancelImageImport: () => view.current?.cancelImageImport(),
			blur: () => view.current?.blur(),
			toggleFormat: surface.toggleFormat,
			setLink: surface.setLink,
			setColor: surface.setColor,
			setAlignment: surface.setAlignment,
			indent: surface.indent,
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
				assets={assets}
				ref={view}
				autoFocus={focusOnMount.current}
				editorLabel={accessibilityLabel}
				snapshot={snapshot.native}
				acceptsImages={!!assets}
				onImageImportChange={({ nativeEvent }) =>
					onImageImportChange?.(nativeEvent.loading)
				}
				onImagePreviewError={({ nativeEvent }) => {
					const image = snapshot.native.images.find(
						(item) => item.id === nativeEvent.id,
					);
					if (
						image &&
						assets?.preview?.(image.src) === nativeEvent.uri
					)
						onImagePreviewError?.(image.src);
				}}
				onPenInput={({ nativeEvent }) =>
					surface.receive(nativeEvent, assets, onImageImportError)
				}
				onRendered={({ nativeEvent }) =>
					surface.rendered(nativeEvent.revision)
				}
				onPenFocus={() => {
					focused.current = true;
					editor.internals.emit("focusWithinChange", true);
					onFocus?.();
				}}
				onPenBlur={() => {
					focused.current = false;
					editor.internals.emit("focusWithinChange", false);
					onBlur?.();
				}}
			/>
		</Suspense>
	);
}
