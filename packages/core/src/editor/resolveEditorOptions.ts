import type {
	CreateEditorOptions,
	CRDTAdapter,
	CRDTDocument,
	DocumentProfile,
	SchemaRegistry,
} from "@input/pen-types";
import { yjsAdapter } from "@input/pen-yjs";
import { createEmptySchema } from "../schema/emptySchema";

export function resolveDocumentProfile(
	adapter: CRDTAdapter,
	document: CRDTDocument,
	requested?: DocumentProfile,
): DocumentProfile {
	return adapter.getDocumentProfile?.(document) ?? requested ?? "structured";
}

export function resolveEditorPreset(
	options: CreateEditorOptions,
	documentProfile: DocumentProfile,
) {
	const schema = options.schema ?? createEmptySchema();
	const preset = options.preset?.resolve({ schema, documentProfile });
	return {
		schema: options.schema ?? preset?.schema ?? schema,
		extensions: [
			...(preset?.extensions ?? []),
			...(options.extensions ?? []),
		],
	};
}

/** Resolve the schema without opening a session. An existing document supplies
 * its profile. For a new document this uses the requested profile or structured
 * without calling a custom adapter's createDocument. */
export function resolveEditorSchema(
	options: CreateEditorOptions = {},
): SchemaRegistry {
	if (options.schema) return options.schema;
	if (!options.preset) return createEmptySchema();
	const session = options.documentSession;
	const scope = options.documentScopeId
		? session?.getScope(options.documentScopeId)
		: null;
	const document = (scope ?? session?.rootScope)?.doc ?? options.document;
	const profile = document
		? resolveDocumentProfile(
				session?.adapter ?? options.crdt ?? yjsAdapter(),
				document,
				options.documentProfile,
			)
		: (options.documentProfile ?? "structured");
	return resolveEditorPreset(options, profile).schema;
}
