import type { BlockHandle, CRDTDocument, Editor } from "@input/pen-types";

import { affectedBlockIdsFromSummary } from "../changes/affectedBlocks";
import {
	blockDirectionFacet,
	defaultDirectionFacet,
	type BlockDirectionResolver,
} from "../facets/directionFacets";
import { createDirectionCache, type DirectionCache } from "./cache";
import {
	type BlockDirection,
	type BlockDirectionSetting,
	resolveFirstStrong,
} from "./firstStrong";

/** The facet outputs one resolution reads, each read once per call. */
type DirectionFacets = {
	base: BlockDirection;
	resolvers: readonly BlockDirectionResolver[];
};

type DirectionSession = {
	cache: DirectionCache;
	/** `base:resolverCount`; rebuilt only when either part changes. */
	facetKey: string;
	base: BlockDirection | null;
	resolverCount: number;
	/**
	 * The document the cached revisions were read against. A load or scope
	 * replacement binds another document without a commit, so the same block
	 * id can come back with other text at an unchanged revision.
	 */
	doc: CRDTDocument | null;
};

const sessions = new WeakMap<Editor, DirectionSession>();

function asDirectionSetting(value: unknown): BlockDirectionSetting | undefined {
	if (value === "ltr" || value === "rtl" || value === "auto") {
		return value;
	}
	return undefined;
}

/**
 * The block's resolved direction (DIR1). `props` are the block's props as
 * the caller has just read them from `block`, so a renderer that already
 * holds them does not build the record a second time; omitted, they are
 * read from the block on a cache miss.
 */
export function resolveBlockDirection(
	editor: Editor,
	block: BlockHandle,
	props?: Readonly<Record<string, unknown>>,
): BlockDirection {
	const session = sessionFor(editor);
	syncDocument(session, editor);
	const facets = syncFacets(session, editor);
	// The revision moves with every commit that changes the block's text or
	// props, so a hit needs neither the text nor a fingerprint of it.
	const revision = editor.getBlockRevision(block.id);
	const cached = session.cache.get(block.id, revision, session.facetKey);
	if (cached) {
		return cached;
	}
	// `props` builds a fresh record from the block map on every read.
	const direction = computeBlockDirection(
		editor,
		block,
		block.textContent(),
		props ?? block.props,
		facets,
	);
	session.cache.set(block.id, revision, direction, session.facetKey);
	return direction;
}

function computeBlockDirection(
	editor: Editor,
	block: BlockHandle,
	text: string,
	props: Readonly<Record<string, unknown>>,
	facets: DirectionFacets,
): BlockDirection {
	const setting = asDirectionSetting(props.direction);
	const base = facets.base;
	switch (setting) {
		case "ltr":
		case "rtl":
			return setting;
		case "auto":
			return resolveFirstStrong(text, base);
		case undefined: {
			const fromFacet = firstFacetDirection(editor, block, facets.resolvers);
			if (fromFacet) {
				return fromFacet;
			}
			return resolveFirstStrong(text, base);
		}
		default: {
			const _exhaustive: never = setting;
			return _exhaustive;
		}
	}
}

function firstFacetDirection(
	editor: Editor,
	block: BlockHandle,
	resolvers: readonly BlockDirectionResolver[],
): BlockDirection | undefined {
	for (const resolver of resolvers) {
		const result = readResolver(editor, resolver, block);
		if (result === "ltr" || result === "rtl") {
			return result;
		}
	}
	return undefined;
}

function readResolver(
	editor: Editor,
	resolver: BlockDirectionResolver,
	block: BlockHandle,
): BlockDirection | null | undefined {
	try {
		return resolver(block, editor);
	} catch (error) {
		if (editor.internals.hasListeners("diagnostic")) {
			editor.internals.emit("diagnostic", {
				code: "block-direction-resolver",
				level: "warn",
				source: "direction",
				message: "pen.blockDirection resolver threw",
				error,
			});
		}
		return undefined;
	}
}

function readDefaultDirection(editor: Editor): BlockDirection {
	const value = editor.facet(defaultDirectionFacet);
	return value === "rtl" ? "rtl" : "ltr";
}

function readResolvers(editor: Editor): readonly BlockDirectionResolver[] {
	const value = editor.facet(blockDirectionFacet);
	return Array.isArray(value) ? value : [];
}


function sessionFor(editor: Editor): DirectionSession {
	const existing = sessions.get(editor);
	if (existing) {
		return existing;
	}
	const cache = createDirectionCache();
	editor.on("commit", (event) => {
		for (const blockId of affectedBlockIdsFromSummary(event.summary)) {
			cache.invalidate(blockId);
		}
	});
	const session: DirectionSession = {
		cache,
		facetKey: "",
		base: null,
		resolverCount: -1,
		doc: null,
	};
	sessions.set(editor, session);
	return session;
}

function syncDocument(session: DirectionSession, editor: Editor): void {
	// The bound scope's document is the editor's CRDT document; reading it
	// through `internals` would build that whole record on every call.
	const doc = editor.documentScope.doc;
	if (session.doc !== doc) {
		session.doc = doc;
		session.cache.clear();
	}
}

function syncFacets(session: DirectionSession, editor: Editor): DirectionFacets {
	const facets: DirectionFacets = {
		base: readDefaultDirection(editor),
		resolvers: readResolvers(editor),
	};
	if (
		session.base !== facets.base ||
		session.resolverCount !== facets.resolvers.length
	) {
		session.base = facets.base;
		session.resolverCount = facets.resolvers.length;
		session.facetKey = `${facets.base}:${facets.resolvers.length}`;
		session.cache.clear();
	}
	return facets;
}
