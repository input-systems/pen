import {
	copySelection,
	readPaste,
	insertBlocks,
	type NativePaste,
} from "./clipboard";
import {
	applyImageEdit,
	prepareImageInsertion,
	getCommandRegistry,
	historyRedo,
	historyUndo,
	indent,
	outdent,
	insertText,
	isCollapsed,
	splitBlock,
	toggleMark,
} from "@input/pen-core";
import { type ChangeSummary, type Editor, type Point } from "@input/pen-types";

import {
	getFormatState,
	getInsertMarks,
	getLinkRange,
	isBlockFormat,
	selectedTextBlocks,
	toggleBlockFormat,
	type PenFormat,
	type PenFormatState,
	type TypingMarks,
} from "./formatting";
import {
	importImages,
	type NativeAssetProvider,
	type NativeImageFile,
} from "./images";
import { PendingChanges } from "./pendingChanges";
import {
	getCursors,
	getPeerSource,
	getProjection,
	getSelection,
	toPenRange,
	type NativeRange,
} from "./projection";

/** The selection in UTF-16 offsets, its input sequence and the last revision shown by the view. */
export interface NativeSelection extends NativeRange {
	seq: number;
	revision: number;
}

/** A range replacement against the displayed revision, with the selection after replacement. */
export interface NativeEdit extends NativeSelection {
	text: string;
	selectionStart: number;
	selectionEnd: number;
}

/** All input from a native view shares a sequence, including history requests. */
export type NativeInput =
	| NativeSelection
	| NativeEdit
	| (NativeSelection & { paste: NativePaste })
	| (NativeSelection & { files: NativeImageFile[]; partial?: boolean })
	| (NativeSelection & { moveImage: string })
	| { history: "undo" | "redo"; seq: number; revision: number };

export type NativeSnapshot = ReturnType<
	ReturnType<typeof createNativeSurface>["getSnapshot"]
>["native"];

/** Bind a ready editor to one native view. Subscribe while mounted and report each rendered revision. */
export function createNativeSurface(
	editor: Editor,
	canEdit: () => boolean = () => true,
) {
	// ranges, history and collaborators belong to the mounted document
	const scope = editor.documentScope;
	const registry = getCommandRegistry(editor);
	if (!registry) throw new Error("Missing Pen command registry");
	const dispatch = registry.dispatch.bind(registry);
	const peers = getPeerSource(editor);
	const changes = new PendingChanges();
	const listeners = new Set<() => void>();
	// flushes waiting for an acknowledged frame to render
	const waiters = new Set<() => void>();
	let detach: (() => void) | null = null;
	let typing: TypingMarks = {};
	// track rendered and corrected frames separately from the input sequence
	let revision = 0;
	let ack = 0;
	let lastRendered = -1;
	let lastRejected = -1;
	let lastRemote = -1;
	// an ambiguous edit makes later offsets unreliable until the correction is visible
	let unmappedUntil = -1;
	let projection = getProjection(editor);
	let snapshot = getSnapshot();
	// the input being applied publishes one frame, together with its acknowledgment
	let receiving: NativeInput | null = null;

	function getSnapshot(previous?: PenFormatState) {
		const selection = getSelection(editor, projection);
		const format = getFormatState(editor, projection, selection, typing);
		const unchanged =
			previous &&
			(Object.keys(format) as (keyof PenFormatState)[]).every(
				(key) => format[key] === previous[key],
			);
		return {
			format: unchanged ? previous : format,
			native: {
				text: projection.text,
				runs: projection.runs,
				clipboard: copySelection(editor, projection, selection),
				images: projection.images,
				...selection,
				ack,
				revision,
				cursors: getCursors(peers, projection),
				canUndo: editor.undoManager.canUndo(),
				canRedo: editor.undoManager.canRedo(),
			},
		};
	}

	function publish() {
		if (receiving) return;
		if (editor.documentScope !== scope) return settle();
		revision++;
		snapshot = getSnapshot(snapshot.format);
		for (const listener of listeners) listener();
		settle();
	}

	function settle() {
		for (const check of waiters) check();
	}

	function refresh(summary?: ChangeSummary) {
		// replacements and pastes each record one mapping for the complete input
		if (receiving && ("text" in receiving || "paste" in receiving)) return;
		if (editor.documentScope !== scope) return settle();
		const next = getProjection(editor);
		changes.record(revision + 1, projection, next, summary);
		projection = next;
		publish();
	}

	function attach() {
		const offCommit = editor.on("commit", (event) => {
			if (event.source === "remote") lastRemote = revision + 1;
			refresh(event.summary);
		});
		const offSelection = editor.onSelectionChange(({ origin }) => {
			if (editor.documentScope !== scope) return settle();
			// typing and remote edits carry the caret, a new selection starts a new typing group
			if (
				origin === "pointer" ||
				origin === "programmatic" ||
				origin === "restore"
			) {
				editor.undoManager.stopCapturing();
				typing = {};
			}
			publish();
		});
		const offPeers = peers?.subscribe(publish);
		const offHistory = editor.undoManager.onStackChange(publish);
		detach = () => {
			offPeers?.();
			offHistory();
			offSelection();
			offCommit();
		};
		refresh();
	}

	function select(range: NativeRange, origin: "pointer" | "keyboard") {
		const image = projection.images.find(
			(image) =>
				range.start === image.start && range.end === image.start + 1,
		);
		if (image) {
			editor.selectBlock(image.id, { origin });
			return true;
		}
		const points = toPenRange(projection, range);
		if (points)
			editor.selectTextRange(points.anchor, points.focus, { origin });
		return points !== null;
	}

	function insert(anchor: Point, focus: Point, text: string) {
		if (
			editor.getBlock(anchor.blockId)?.type === "image" ||
			editor.getBlock(focus.blockId)?.type === "image"
		) {
			return applyImageEdit(editor, { anchor, focus }, { text });
		}
		editor.selectTextRange(anchor, focus, { origin: "keyboard" });
		const marks = getInsertMarks(editor, typing);
		const [first = "", ...lines] = text.split("\n");
		const last = lines.pop();
		if (last === undefined) return dispatch(insertText, { text, marks });
		// only a lone newline is Enter, with rules such as leaving an empty list item (I6)
		if (!first && !last && !lines.length)
			return (
				(isCollapsed(editor.selection) ||
					dispatch(insertText, { text: "" })) &&
				dispatch(splitBlock, undefined)
			);
		const block = editor.getBlock(anchor.blockId);
		if (!block) return false;
		return insertBlocks(
			editor,
			anchor,
			focus,
			[first, ...lines, last].map((line) => ({
				type: block.type,
				props: { ...block.props },
				segments: [{ type: "text", text: line, attributes: marks }],
			})),
		);
	}

	function replace(edit: NativeEdit) {
		let expected = projection.text;
		// resolve every range before editing; they come right to left so earlier offsets stay valid
		const { edits, ambiguous } = changes.mapEdit(edit, edit.text.length);
		if (ambiguous) {
			unmappedUntil = revision + 1;
			return false;
		}
		const ranges = edits.map(({ from, to, insertLength }) => {
			const text = insertLength
				? changes.normalizeLineBreaks(revision + 1, from, edit.text)
				: "";
			expected = expected.slice(0, from) + text + expected.slice(to);
			const points = toPenRange(projection, { start: from, end: to });
			return points && { ...points, text };
		});
		const touchesImage = ranges.some(
			(range) =>
				range &&
				[range.anchor, range.focus].some(
					(point) => editor.getBlock(point.blockId)?.type === "image",
				),
		);
		let accepted = false;
		if (
			canEdit() &&
			(!touchesImage || ranges.length === 1) &&
			ranges.every((range) => range !== null)
		) {
			accepted = ranges.every(({ anchor, focus, text }) =>
				insert(anchor, focus, text),
			);
			projection = getProjection(editor);
		}
		if (expected !== projection.text) {
			// the view shows text Pen did not produce; later input maps through the correction
			changes.record(
				revision + 1,
				{ ...projection, text: expected },
				projection,
			);
			// a handled Enter can exit an empty list without inserting a newline (I6)
			return (
				(touchesImage && accepted) ||
				(accepted &&
					edit.start === edit.end &&
					/^(?:\r\n?|\n)$/.test(edit.text))
			);
		}
		const { selectionStart: start, selectionEnd: end } = edit;
		if (accepted) select(changes.map({ start, end }), "keyboard");
		return accepted;
	}

	function rendered(frame: number) {
		changes.rendered(frame);
		lastRendered = Math.max(lastRendered, frame);
		settle();
	}

	function receive(
		input: NativeInput,
		assets?: NativeAssetProvider,
		onImageImportError?: () => void,
	) {
		if (!detach || input.seq <= ack) return;
		if (editor.documentScope !== scope) return settle();
		rendered(input.revision);
		receiving = input;
		let accepted = false;
		try {
			if ("start" in input && input.revision < unmappedUntil) return;
			if ("text" in input) accepted = replace(input);
			else if (
				"files" in input ||
				"moveImage" in input ||
				"paste" in input
			) {
				if (!canEdit()) return;
				const range = changes.map(input, "replace");
				if (!range) return;
				const points = toPenRange(projection, range);
				if (!points) return;
				editor.undoManager.stopCapturing();
				if ("paste" in input) {
					const blocks = readPaste(editor, input.paste);
					typing = {};
					if (blocks.length)
						accepted = insertBlocks(
							editor,
							points.anchor,
							points.focus,
							blocks,
						);
					else if (
						input.paste.plain &&
						!input.paste.plain.includes("\uFFFC")
					)
						accepted = insert(
							points.anchor,
							points.focus,
							input.paste.plain.replace(/\r\n?/g, "\n"),
						);
					// UIKit still has the old selection until the acknowledgment is drawn.
					// Map follow-up typing through the whole paste, not its intermediate splits.
					projection = getProjection(editor);
					if (accepted)
						changes.recordPaste(
							revision + 1,
							range,
							getSelection(editor, projection).end,
						);
				} else if ("moveImage" in input) {
					accepted = applyImageEdit(editor, points, {
						moveImage: input.moveImage,
					});
				} else if (assets && input.files.length <= 256) {
					const insert = prepareImageInsertion(editor, points);
					if (!insert) return;
					const count = importImages(
						editor,
						input.files,
						assets,
						insert,
					);
					accepted = count > 0;
					if (
						accepted &&
						(input.partial || count < input.files.length)
					)
						onImageImportError?.();
				}
				editor.undoManager.stopCapturing();
			} else if ("history" in input) {
				if (!canEdit()) return;
				typing = {};
				dispatch(
					input.history === "undo" ? historyUndo : historyRedo,
					undefined,
				);
				accepted = true;
			} else {
				select(changes.map(input), "pointer");
				accepted = true;
			}
		} finally {
			receiving = null;
			// even a refused input advances the sequence so the view can draw the correction
			if (!accepted) lastRejected = revision + 1;
			if ("files" in input && !accepted) onImageImportError?.();
			ack = input.seq;
			publish();
		}
	}

	function format(
		key:
			| PenFormat
			| "link"
			| "textColor"
			| "backgroundColor"
			| "textAlignment"
			| "indent"
			| "outdent",
		value?: { href: string } | { color: string } | null,
		alignment?: string,
	) {
		if (!detach || editor.documentScope !== scope || !canEdit()) return;
		const { native, format: state } = snapshot;
		if (!editor.selection) select(native, "pointer");
		if (
			editor.selection?.type !== "text" ||
			!toPenRange(projection, native)
		)
			return;
		if (key === "link" && !state.hasSelection) {
			const link = getLinkRange(projection, native);
			if (!link || !select(link, "pointer")) return;
		}
		editor.undoManager.stopCapturing();
		if (key === "indent" || key === "outdent")
			dispatch(key === "indent" ? indent : outdent, undefined);
		else if (key === "textAlignment") {
			const ops = selectedTextBlocks(editor)
				.filter(
					(block) =>
						editor.schema.resolve(block.type)?.propSchema
							.textAlignment,
				)
				.map((block) => ({
					type: "set-props" as const,
					blockId: block.id,
					props: { textAlignment: alignment },
				}));
			if (ops.length) editor.apply(ops, { origin: "user" });
		} else if (isBlockFormat(key))
			toggleBlockFormat(editor, key, state[key]);
		else if (key !== "link" && !state.hasSelection) {
			const mark =
				value === undefined
					? state[key]
						? null
						: true
					: value && "color" in value
						? value
						: null;
			typing = { ...typing, [key]: mark };
			publish();
		} else dispatch(toggleMark, { mark: key, value });
		editor.undoManager.stopCapturing();
	}

	return {
		subscribe(listener: () => void) {
			listeners.add(listener);
			if (!detach) attach();
			return () => {
				listeners.delete(listener);
				if (listeners.size) return;
				detach?.();
				detach = null;
				settle();
			};
		},
		getSnapshot: () => snapshot,
		receive,
		rendered,
		/** Resolve once the view renders the frame acknowledging `sequence`, to true when that frame shows another writer's change the view had not rendered when flush was called. Reject after a refusal, a detach, two seconds or while editing is blocked. */
		flush(sequence: number | Promise<number>) {
			// capture what was visible before the native flush returns, a correction can render meanwhile
			const attached = detach;
			const reviewed = lastRendered;
			let seq: number | undefined;
			let acknowledged: number | undefined;
			// the view may skip the acknowledgment and draw a later frame containing a peer's edit
			let firstUnseen: number | undefined;
			return new Promise<boolean>((resolve, reject) => {
				const check = () => {
					let error: string | undefined;
					if (!attached || attached !== detach)
						error = "Cannot flush a detached Pen editor";
					else if (editor.documentScope !== scope)
						error =
							"The Pen document changed. Remount the editor before saving.";
					else if (lastRejected > reviewed)
						error =
							"Pen rejected a native edit. Review the corrected document.";
					else if (!canEdit()) error = "Pen editor is read-only";
					else if (seq === undefined || seq > ack) return;
					else {
						acknowledged ??= revision;
						if (lastRemote > reviewed) firstUnseen ??= lastRemote;
						if (lastRendered < acknowledged) return;
					}
					finish(error && new Error(error));
				};
				const finish = (error?: unknown) => {
					clearTimeout(timeout);
					waiters.delete(check);
					if (error) reject(error);
					else
						resolve(
							firstUnseen !== undefined &&
								firstUnseen <= lastRendered,
						);
				};
				const timeout = setTimeout(() => {
					finish(
						new Error("Timed out waiting for the last native edit"),
					);
				}, 2000);
				waiters.add(check);
				Promise.resolve(sequence).then((value) => {
					seq = value;
					if (waiters.has(check)) check();
				}, finish);
				check();
			});
		},
		toggleFormat: (key: PenFormat) => format(key),
		setColor: (
			key: "textColor" | "backgroundColor",
			color: string | null,
		) => format(key, color ? { color } : null),
		setAlignment: (alignment: "left" | "center" | "right") =>
			format("textAlignment", undefined, alignment),
		indent: (direction: "indent" | "outdent") => format(direction),
		setLink: (url: string | null) =>
			format("link", url ? { href: url } : null),
	};
}
