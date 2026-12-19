import { describe, it, expect, vi } from "vitest";
import { open } from "./surface.testHelpers";

import type { NativeAssetProvider } from "../images";

function provider(url = "asset:photo"): NativeAssetProvider {
	return {
		upload: (file) => ({
			id: "photo",
			url,
			mimeType: file.mimetype,
			size: file.size,
		}),
		resolve: (ref) => ref.url,
		delete: vi.fn(),
	};
}

const photo = {
	uri: "file:///photo.png",
	name: "photo.png",
	mimetype: "image/png",
	size: 12,
};

describe("native images", () => {
	it.each(["", "PUBLIC"])(
		"COL4: keeps a concurrent replacement (%s) without copying removed text",
		async (replacement) => {
			const phone = await open();
			phone.edit(0, 0, "hello SECRET");
			const other = await phone.peer();
			phone.surface.receive(
				{
					seq: 2,
					revision: phone.native().revision,
					start: 5,
					end: 5,
					files: [photo],
				},
				provider(),
			);
			other.edit(6, 12, replacement);
			phone.merge(other.doc);
			other.merge(phone.doc);
			expect(phone.native().text).toBe(
				"hello " + replacement + "\n\uFFFC\n",
			);
			expect(other.native().text).toBe(phone.native().text);
		},
	);

	it("COL4: two disconnected photos never duplicate a paragraph", async () => {
		const phone = await open();
		phone.edit(0, 0, "one two");
		const other = await phone.peer();
		for (const side of [phone, other]) {
			side.surface.receive(
				{
					seq: side.native().ack + 1,
					revision: side.native().revision,
					start: 3,
					end: 3,
					files: [photo],
				},
				provider(),
			);
		}
		phone.merge(other.doc);
		other.merge(phone.doc);
		expect(phone.native().images).toHaveLength(2);
		expect(phone.native().text.replace(/[\uFFFC\n]/g, "")).toBe("one two");
		expect(other.native().text).toBe(phone.native().text);
	});

	it("C2: native typing follows a split past the entire photo batch before render", async () => {
		const { edit, surface, native } = await open("standalone");
		edit(0, 0, "hello world");
		const revision = native().revision;
		edit(5, 5, " in");
		const before = native().revision;
		surface.receive(
			{ seq: 3, revision, start: 5, end: 5, files: [photo, photo] },
			provider(),
		);
		surface.receive({
			seq: 4,
			revision: before,
			start: 8,
			end: 8,
			text: "a",
			selectionStart: 9,
			selectionEnd: 9,
		});
		surface.rendered(native().revision);
		await surface.flush(4);
		expect(native().text).toBe("hello\n\uFFFC\n\uFFFC\n ina world");
		expect(native().start).toBe(native().text.indexOf(" world"));
	});

	it.each([true, false])(
		"N1: finalizes the exact accepted refs before returning (resolved %s)",
		async (resolved) => {
			const { surface, native } = await open();
			const old = provider();
			const beginImport = vi.fn();
			const finishImport = vi.fn();
			const assets = {
				...old,
				beginImport,
				finishImport,
				resolve: () => (resolved ? "asset:photo" : ""),
			};
			surface.receive(
				{
					seq: 1,
					start: 0,
					end: 0,
					revision: native().revision,
					files: [photo],
				},
				assets,
			);
			expect(beginImport).toHaveBeenCalledOnce();
			expect(finishImport).toHaveBeenCalledExactlyOnceWith(
				resolved ? [old.upload(photo)] : [],
			);
		},
	);
	it.each(["source", "identity"])(
		"C2: refuses a stale photo replacement after a peer changes its %s",
		async (change) => {
			const { native, editor, surface, peer, merge } = await open();
			editor.apply([
				{
					type: "insert-block",
					blockType: "image",
					blockId: "pic",
					props: { src: "asset:old" },
					position: "first",
				},
			]);
			const revision = native().revision;
			const other = await peer();
			other.editor.apply(
				change === "source"
					? [
							{
								type: "set-props",
								blockId: "pic",
								props: { src: "asset:peer" },
							},
						]
					: [
							{ type: "delete-block", blockId: "pic" },
							{
								type: "insert-block",
								blockType: "image",
								blockId: "peer",
								props: { src: "asset:peer" },
								position: "first",
							},
						],
			);
			merge(other.doc);
			const assets = provider();
			const upload = vi.spyOn(assets, "upload");
			const failed = vi.fn();
			surface.receive(
				{
					seq: 1,
					revision,
					start: 0,
					end: 1,
					files: [
						{
							uri: "file:///photo.png",
							name: "photo.png",
							mimetype: "image/png",
							size: 12,
						},
					],
				},
				assets,
				failed,
			);
			expect(upload).not.toHaveBeenCalled();
			expect(failed).toHaveBeenCalledTimes(1);
			expect(native().images[0]?.src).toBe("asset:peer");
		},
	);

	it("N1: keeps the caret after text typed while a photo loads", async () => {
		const { edit, native, surface } = await open("standalone");
		edit(0, 0, "Hello");
		edit(5, 5, " wor");
		const file = {
			uri: "file:///photo.png",
			name: "photo.png",
			mimetype: "image/png",
			size: 12,
		};
		surface.receive(
			{
				seq: 3,
				revision: native().revision,
				start: 5,
				end: 5,
				files: [file],
			},
			provider("asset:photo"),
		);
		expect(native().text).toBe("Hello\n\uFFFC\n wor");
		expect(native().start).toBe(native().text.length);
	});

	it.each(["bulletListItem", "numberedListItem", "blockquote"] as const)(
		"N1: toggles %s across a photo without converting it",
		async (format) => {
			const { edit, editor, select, surface, native } = await open();
			edit(0, 0, "before\nafter");
			editor.apply(
				[
					{
						type: "insert-block",
						blockType: "image",
						blockId: "pic",
						props: { src: "asset:photo" },
						position: { after: editor.firstBlock()!.id },
					},
				],
				{ origin: "user" },
			);
			for (const expected of [format, "paragraph"]) {
				select(0, native().text.length);
				surface.toggleFormat(format);
				expect(editor.firstBlock()?.type).toBe(expected);
				expect(editor.lastBlock()?.type).toBe(expected);
				expect(native().images).toMatchObject([
					{ id: "pic", src: "asset:photo" },
				]);
			}
		},
	);

	it("N1: leaves a paragraph before hidden history after deleting the only photo", async () => {
		const { edit, editor, native } = await open();
		editor.apply(
			[
				{
					type: "insert-block",
					blockType: "image",
					blockId: "pic",
					props: { src: "asset:photo" },
					position: "first",
				},
				{
					type: "insert-block",
					blockType: "divider",
					blockId: "history",
					props: {},
					position: "last",
				},
				{ type: "delete-block", blockId: editor.firstBlock()!.id },
			],
			{ origin: "user" },
		);
		edit(0, 1, "");
		expect(editor.firstBlock()?.type).toBe("paragraph");
		edit(0, 0, "reply");
		expect(native().text).toBe("reply");
		expect(editor.lastBlock()?.id).toBe("history");
	});

	it("N1: replacing the first paragraph with a photo leaves no extra blank line", async () => {
		const { edit, native, surface } = await open();
		edit(0, 0, "abc\ndef");
		const file = {
			uri: "file:///photo.png",
			name: "photo.png",
			mimetype: "image/png",
			size: 12,
		};
		surface.receive(
			{
				seq: 2,
				revision: native().revision,
				start: 0,
				end: 5,
				files: [file],
			},
			provider("asset:photo"),
		);
		expect(native().text).toBe("\uFFFC\nef");
	});

	it("N1: multiline paste over a single photo makes separate paragraphs and undoes together", async () => {
		const { edit, editor, native, history } = await open();
		edit(0, 0, "after");
		editor.apply(
			[
				{
					type: "insert-block",
					blockType: "image",
					blockId: "pic",
					props: { src: "asset:1" },
					position: "first",
				},
			],
			{ origin: "user" },
		);
		edit(0, 1, "one\n\ntwo");
		expect(native().text).toBe("one\n\ntwo\nafter");
		expect(editor.documentState.rootBlockIds()).toHaveLength(4);
		history("undo");
		expect(native().text).toBe("\uFFFC\nafter");
	});

	it.each([
		[2, 2, "REMOTE", "ABREMOTECDE"],
		[2, 3, "", "ABDE"],
	] as const)(
		"N1: cancels an image replacement over a peer edit at [%i, %i]",
		async (start, end, text, expected) => {
			const { edit, native, peer, merge, surface } = await open();
			edit(0, 0, "ABCDE");
			const revision = native().revision;
			const other = await peer();
			other.edit(start, end, text);
			merge(other.doc);

			const file = {
				uri: "file:///photo.png",
				name: "photo.png",
				mimetype: "image/png",
				size: 12,
			};
			const assets = provider();
			const upload = vi.spyOn(assets, "upload");
			const onError = vi.fn();
			surface.receive(
				{ seq: 2, revision, start: 1, end: 4, files: [file] },
				assets,
				onError,
			);
			expect(native().text).toBe(expected);
			expect(upload).not.toHaveBeenCalled();
			expect(onError).toHaveBeenCalledOnce();
		},
	);

	it("N1: maps an image replacement past a peer edit before the selection", async () => {
		const { edit, native, peer, merge, surface } = await open();
		edit(0, 0, "ABCDE");
		const revision = native().revision;
		const other = await peer();
		other.edit(0, 0, "REMOTE");
		merge(other.doc);
		const file = {
			uri: "file:///photo.png",
			name: "photo.png",
			mimetype: "image/png",
			size: 12,
		};
		surface.receive(
			{ seq: 2, revision, start: 1, end: 4, files: [file] },
			provider("asset:photo"),
		);
		expect(native().text).toBe("REMOTEAE\n\uFFFC\n");
	});

	it.each(["", "new", "one\ntwo"])(
		"N1: replaces a whole message beginning with a photo with %j, then undoes",
		async (text) => {
			const { editor, native, edit, history } = await open();
			edit(0, 0, "old\nmessage");
			editor.apply(
				[
					{
						type: "insert-block",
						blockType: "image",
						blockId: "pic",
						props: { src: "asset:1" },
						position: "first",
					},
				],
				{ origin: "user" },
			);
			const original = native().text;
			edit(0, original.length, text);
			expect(native().text).toBe(text);
			history("undo");
			expect(native().text).toBe(original);
		},
	);

	it("N1: preserves both text and the unselected part of an image boundary", async () => {
		const { editor, native, edit, history } = await open();
		edit(0, 0, "before\nafter");
		editor.apply(
			[
				{
					type: "insert-block",
					blockType: "image",
					blockId: "pic",
					props: { src: "asset:1" },
					position: { after: editor.firstBlock()!.id },
				},
			],
			{ origin: "user" },
		);
		edit(3, 8, "!");
		expect(native().text).toBe("bef!\nafter");
		history("undo");
		edit(7, 11, "?");
		expect(native().text).toBe("before\n?ter");
	});

	it.each([1, 5])(
		"N1: a photo replaces a selection ending at %i in one undo step",
		async (end) => {
			const { editor, native, edit, surface } = await open();
			edit(0, 0, "old");
			editor.apply(
				[
					{
						type: "insert-block",
						blockType: "image",
						blockId: "pic",
						props: { src: "asset:1" },
						position: "first",
					},
				],
				{ origin: "user" },
			);
			surface.receive(
				{
					start: 0,
					end,
					seq: 2,
					revision: native().revision,
					files: [
						{
							uri: "file:///x",
							name: "a",
							mimetype: "image/png",
							size: 5,
						},
					],
				},
				provider("asset:2"),
			);
			expect(native().images.map((i) => i.src)).toEqual(["asset:2"]);
			expect(native().text).toBe(end === 1 ? "\uFFFC\nold" : "\uFFFC\n");
			surface.receive({
				seq: 3,
				revision: native().revision,
				history: "undo",
			});
			expect(native().text).toBe("\uFFFC\nold");
			expect(native().images[0]?.src).toBe("asset:1");
		},
	);
	it("N1: projects an image between paragraphs, selects, deletes and restores it", async () => {
		const { editor, native, edit, select, history } = await open();
		edit(0, 0, "Hi🎵\nBye");
		editor.apply(
			[
				{
					type: "insert-block",
					blockId: "pic",
					blockType: "image",
					props: { src: "input-file:123", alt: "photo", width: 220 },
					position: { after: editor.firstBlock()!.id },
				},
			],
			{ origin: "user" },
		);
		expect(native().text).toBe("Hi🎵\n\uFFFC\nBye");
		expect(native().images).toMatchObject([
			{ id: "pic", start: 5, src: "input-file:123", width: 220 },
		]);
		select(5, 6);
		expect(editor.selection).toMatchObject({
			type: "block",
			blockIds: ["pic"],
		});
		edit(5, 6, "");
		expect(native().text).toBe("Hi🎵\nBye");
		history("undo");
		expect(native().text).toBe("Hi🎵\n\uFFFC\nBye");
	});
	it("N1: inserts at the caret and moves the original block without copying it", async () => {
		const { editor, native, edit, surface } = await open("standalone");
		edit(0, 0, "beforeafter");
		surface.receive(
			{
				seq: 2,
				revision: native().revision,
				start: 6,
				end: 6,
				files: [
					{
						uri: "file:///tmp/test",
						name: "test.png",
						mimetype: "image/png",
						size: 9,
					},
				],
			},
			provider("input-file:1"),
		);
		expect(native().text).toBe("before\n\uFFFC\nafter");
		const id = native().images[0]!.id;
		surface.receive({
			seq: 3,
			revision: native().revision,
			start: 0,
			end: 0,
			moveImage: id,
		});
		expect(native().text).toBe("\uFFFC\nbefore\nafter");
		expect(editor.firstBlock()?.id).toBe(id);
		expect(native().images).toHaveLength(1);
	});
	it("N1: typing after a photo keeps it in place ahead of an omitted block", async () => {
		const { editor, surface, native, edit } = await open();
		edit(0, 0, "hello");
		editor.apply(
			[
				{
					type: "insert-block",
					blockId: "trailing",
					blockType: "divider",
					props: {},
					position: "last",
				},
			],
			{ origin: "user" },
		);
		surface.receive(
			{
				seq: 2,
				revision: native().revision,
				start: 5,
				end: 5,
				files: [
					{
						uri: "file:///tmp/file",
						size: 5,
						mimetype: "image/png",
						name: "file",
					},
				],
			},
			provider("asset:1"),
		);
		expect(native().text).toBe("hello\n\uFFFC\n");
		expect(native().start).toBe(8);
		expect(editor.lastBlock()?.id).toBe("trailing");
	});
	it("N1: a backward delete from the following line selects the image without deleting neighboring text", async () => {
		const { editor, native, edit } = await open();
		edit(0, 0, "Hi\nBye");
		editor.apply(
			[
				{
					type: "insert-block",
					blockId: "photo",
					blockType: "image",
					props: { src: "asset:photo" },
					position: { after: editor.firstBlock()!.id },
				},
			],
			{ origin: "user" },
		);
		edit(4, 5, "");
		expect(native()).toMatchObject({
			text: "Hi\n\uFFFC\nBye",
			start: 3,
			end: 4,
		});
		edit(3, 4, "");
		expect(native().text).toBe("Hi\nBye");
	});
	it("N1: reports a partial photo import once and keeps the accepted photo", async () => {
		const { surface, native } = await open();
		const file = {
			uri: "file:///tmp/pic",
			name: "pic",
			size: 2,
			mimetype: "image/png",
		};
		let errors = 0;
		surface.receive(
			{
				seq: 1,
				revision: native().revision,
				start: 0,
				end: 0,
				partial: true,
				files: [file, { ...file, size: 100 }, { ...file, size: 101 }],
			},
			{ ...provider(), maxSize: 10 },
			() => {
				errors++;
			},
		);
		expect(native().images).toMatchObject([{ src: "asset:photo" }]);
		expect(errors).toBe(1);
	});
	it("N1: does not take files after a document becomes read-only", async () => {
		const { surface, native } = await open(undefined, () => false);
		const upload = vi.fn();
		surface.receive(
			{
				seq: 1,
				revision: native().revision,
				start: 0,
				end: 0,
				files: [
					{
						uri: "file:///tmp/file",
						size: 5,
						mimetype: "image/png",
						name: "file",
					},
				],
			},
			{ ...provider(), upload },
		);
		expect(upload).not.toHaveBeenCalled();
		expect(native().images).toEqual([]);
	});
});
