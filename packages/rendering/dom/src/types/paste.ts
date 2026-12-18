import type { AssetProvider, Importer } from "@input/pen-types";
import type { PendingBlock } from "@input/pen-core";

/** Optional HTML, Markdown and asset handlers. Missing keys retain the editor's providers. */
export interface PasteImporters {
	html?: Importer<string, PendingBlock[]>;
	markdown?: Importer<string, PendingBlock[]>;
	assets?: AssetProvider;
}
