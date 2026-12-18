import { marksAtOffset } from "@input/pen-core";
import type { SchemaRegistry } from "@input/pen-types";
import type { FieldEditorTextLike } from "./crdt";

/**
 * Enforces InlineSchema.expand policy at every text insertion point.
 * See `spec/rules/commands.md` D7.
 */
export function resolveMarksAtPosition(
	ytext: FieldEditorTextLike,
	offset: number,
	registry: SchemaRegistry,
): Record<string, unknown> | undefined {
	const marks = marksAtOffset(ytext.toDelta(), offset, registry);
	return Object.keys(marks).length ? marks : undefined;
}
