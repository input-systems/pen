import { createHeadlessEditor } from "@input/pen-core";
import { multiplayerExtension } from "@input/pen-multiplayer";
import { createDefaultSchema } from "@input/pen-schema";
import { undoExtension } from "@input/pen-undo";
import {
	createRemoteUpdateOrigin,
	wrapYjsDocument,
	yjsAdapter,
} from "@input/pen-yjs";
import { createYjsAwareness } from "@input/pen-yjs/awareness";
import { afterEach } from "vitest";
import * as Y from "yjs";

import { createNativeSurface } from "../nativeSurface";

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
	await Promise.all(cleanup.splice(0).map((dispose) => dispose()));
});

/** A collaborative editor bound to a surface, with helpers that act as the native view. */
export async function open(
	source: Y.Doc | "standalone" = new Y.Doc(),
	canEdit?: () => boolean,
) {
	const shared = source !== "standalone";
	const doc = shared ? source : new Y.Doc();
	const crdt = yjsAdapter({ awareness: createYjsAwareness });
	const editor = createHeadlessEditor({
		...(shared ? { crdt, document: wrapYjsDocument(crdt, doc) } : {}),
		documentProfile: "structured",
		preset: {
			resolve: () => ({
				schema: createDefaultSchema(),
				extensions: [
					undoExtension(),
					...(shared
						? [
								multiplayerExtension({
									user: {
										id: String(doc.clientID),
										name: "Writer",
									},
								}),
							]
						: []),
				],
			}),
		},
	});
	await editor.whenReady();

	const surface = createNativeSurface(editor, canEdit);
	const unsubscribe = surface.subscribe(() => undefined);
	cleanup.push(async () => {
		unsubscribe();
		await editor.destroy();
		doc.destroy();
	});

	let seq = 0;
	const native = () => surface.getSnapshot().native;
	const format = () => surface.getSnapshot().format;
	const edit = (
		start: number,
		end: number,
		text: string,
		revision = native().revision,
	) => {
		const caret = start + text.length;
		surface.receive({
			start,
			end,
			text,
			seq: ++seq,
			revision,
			selectionStart: caret,
			selectionEnd: caret,
		});
	};
	const select = (
		start: number,
		end: number,
		revision = native().revision,
	) => {
		surface.receive({ start, end, seq: ++seq, revision });
	};
	const history = (action: "undo" | "redo", revision = native().revision) => {
		surface.receive({ history: action, seq: ++seq, revision });
	};
	// the view displays the latest frame
	const render = () => {
		surface.rendered(native().revision);
	};
	const peer = () => {
		const copy = new Y.Doc();
		Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
		return open(copy);
	};
	const merge = (other: Y.Doc) => {
		Y.applyUpdate(
			doc,
			Y.encodeStateAsUpdate(other, Y.encodeStateVector(doc)),
			createRemoteUpdateOrigin(),
		);
	};
	return {
		doc,
		editor,
		surface,
		native,
		format,
		edit,
		select,
		history,
		render,
		peer,
		merge,
	};
}

export function insertDivider(
	editor: Awaited<ReturnType<typeof open>>["editor"],
	blockId: string,
) {
	const first = editor.firstBlock();
	if (!first) throw new Error("Missing first block");
	editor.apply([
		{
			type: "insert-block",
			blockId,
			blockType: "divider",
			props: {},
			position: { after: first.id },
		},
	]);
}
