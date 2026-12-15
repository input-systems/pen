import { createHeadlessEditor } from "@input/pen-core";
import { createDefaultSchema } from "@input/pen-schema";
import { undoExtension } from "@input/pen-undo";
import {
	createRemoteUpdateOrigin,
	wrapYjsDocument,
	yjsAdapter,
} from "@input/pen-yjs";
import * as Y from "yjs";
import { createNativeSurface } from "./dist/index.mjs";

async function open(doc) {
	const crdt = yjsAdapter();
	const editor = createHeadlessEditor({
		crdt,
		document: wrapYjsDocument(crdt, doc),
		documentProfile: "structured",
		preset: {
			resolve: () => ({
				schema: createDefaultSchema(),
				extensions: [undoExtension()],
			}),
		},
	});
	await editor.whenReady();
	const surface = createNativeSurface(editor);
	const frame = () => surface.getSnapshot().native;
	const unsubscribe = surface.subscribe(() => JSON.stringify(frame()));
	let seq = 0;
	function input(start, text) {
		const range = {
			start,
			end: start,
			seq: ++seq,
			revision: frame().revision,
		};
		surface.receive(
			text === undefined
				? range
				: {
						...range,
						text,
						selectionStart: start + text.length,
						selectionEnd: start + text.length,
					},
		);
		surface.rendered(frame().revision);
	}
	return {
		input,
		frame,
		render: () => surface.rendered(frame().revision),
		async close() {
			unsubscribe();
			await editor.destroy();
			doc.destroy();
		},
	};
}

function measure(name, prepare) {
	const times = [];
	for (let i = 0; i < 60; i++) {
		const run = prepare(i);
		const start = performance.now();
		run();
		if (i >= 10) times.push(performance.now() - start);
	}
	times.sort((a, b) => a - b);
	console.log(
		name,
		"p50",
		times[24].toFixed(3),
		"p95",
		times[47].toFixed(3),
		"ms",
	);
}

for (const blocks of [10, 100, 1000]) {
	const doc = new Y.Doc();
	const phone = await open(doc);
	phone.input(
		0,
		Array.from({ length: blocks }, (_, i) =>
			("Paragraph " + i + " ").padEnd(79, "a"),
		).join("\n"),
	);
	console.log(
		blocks,
		"blocks",
		phone.frame().text.length,
		"characters",
		JSON.stringify(phone.frame()).length,
		"bytes",
	);
	const middle = blocks * 40;
	measure("selection", (i) => () => phone.input(middle + i));
	measure("typing", (i) => () => phone.input(middle + i, "x"));
	const other = new Y.Doc();
	Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
	const peer = await open(other);
	measure("remote", (i) => {
		const vector = Y.encodeStateVector(doc);
		peer.input(i, "y");
		const update = Y.encodeStateAsUpdate(other, vector);
		return () => {
			Y.applyUpdate(doc, update, createRemoteUpdateOrigin());
			phone.render();
		};
	});
	if (
		!phone.frame().text.startsWith("y".repeat(60)) ||
		!phone.frame().text.includes("x".repeat(60))
	)
		throw new Error("Edits missing");
	await phone.close();
	await peer.close();
}
