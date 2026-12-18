import { SchemaRegistryImpl } from "./registry";

/** Empty registry for hosts that do not pass `schema` or a preset that provides one. */
export function createEmptySchema(): SchemaRegistryImpl {
	return new SchemaRegistryImpl({
		blocks: [],
		inlines: [],
		onUnknownBlock: () => "passthrough",
	});
}
