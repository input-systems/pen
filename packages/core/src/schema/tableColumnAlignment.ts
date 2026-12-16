/**
 * Reads a table column's explicit alignment for rendering and serialization.
 * @param props - Table block properties.
 * @param column - Zero-based column index.
 * @returns The declared alignment, or undefined for default or invalid values.
 */
export function getTableColumnAlignment(
	props: Record<string, unknown>,
	column: number,
): "left" | "center" | "right" | undefined {
	const values = props.columnAlignments;
	const value = Array.isArray(values) ? values[column] : undefined;
	return value === "left" || value === "center" || value === "right"
		? value
		: undefined;
}
