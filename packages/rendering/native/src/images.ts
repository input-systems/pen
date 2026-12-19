import type { AssetProvider, AssetRef, Editor } from "@input/pen-types";

/** A temporary file produced by a user-initiated paste or photo selection. */
export interface NativeImageFile {
	uri: string;
	name: string;
	mimetype: string;
	size: number;
}

/** UIKit has already prepared the file. Store it synchronously before the input is acknowledged. */
export interface NativeAssetProvider extends AssetProvider<
	NativeImageFile,
	AssetRef
> {
	/** Reserve storage for one synchronous edit before accepting any files. */
	beginImport?(): void;
	/** Complete the batch with only the refs accepted by the editor, or none on refusal. */
	finishImport?(committed: readonly AssetRef[]): void;
}

export function importImages(
	editor: Editor,
	files: NativeImageFile[],
	assets: NativeAssetProvider,
	insert: (images: { src: string }[]) => boolean,
) {
	const refs: AssetRef[] = [];
	let accepted = false;
	assets.beginImport?.();
	try {
		const images = prepareImages(editor, files, assets, refs);
		accepted = images.length > 0 && insert(images);
		return accepted ? refs.length : 0;
	} finally {
		assets.finishImport?.(accepted ? refs : []);
	}
}

function prepareImages(
	editor: Editor,
	files: NativeImageFile[],
	assets: NativeAssetProvider,
	refs: AssetRef[],
) {
	const images: { src: string }[] = [];
	const { maxSize } = assets;
	for (const file of files) {
		const oversize = maxSize !== undefined && file.size > maxSize;
		if (!oversize) {
			try {
				const ref = assets.upload(file, {
					mimeType: file.mimetype,
					maxSize,
				});
				const src = assets.resolve(ref);
				if (src) {
					refs.push(ref);
					images.push({ src });
					continue;
				}
			} catch {
				// Native exceptions may contain private file paths.
			}
		}
		editor.internals.emit("diagnostic", {
			code: "asset-upload-failed",
			level: "error",
			source: "assets",
			message: oversize
				? "Image exceeds the upload limit."
				: "Could not import image.",
			reason: oversize ? "oversize" : "provider",
			size: file.size,
			maxSize,
			fileName: file.name,
		});
	}
	return images;
}
