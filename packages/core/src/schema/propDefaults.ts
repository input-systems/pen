import type { BlockSchema } from "@input/pen-types";

/**
 * A schema's defined prop defaults, read once per schema object: `props`
 * runs per block per render, and Rule 4 per normalized block.
 */
const propDefaultsBySchema = new WeakMap<
	BlockSchema,
	readonly (readonly [string, unknown])[]
>();

export function propDefaultsOf(
	schema: BlockSchema,
): readonly (readonly [string, unknown])[] {
	let defaults = propDefaultsBySchema.get(schema);
	if (!defaults) {
		const entries: (readonly [string, unknown])[] = [];
		for (const [key, propDef] of Object.entries(schema.propSchema ?? {})) {
			const defaultValue = (propDef as Record<string, unknown>).default;
			if (defaultValue !== undefined) entries.push([key, defaultValue]);
		}
		defaults = entries;
		propDefaultsBySchema.set(schema, defaults);
	}
	return defaults;
}
