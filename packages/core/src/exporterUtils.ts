import type { Block, BlockHandle, DocumentState } from "@input/pen-types";
import { isListItemType } from "./editor/listRuns";

/**
 * Group a document-order range for HTML and Markdown. Quotes and list items
 * own their body. Other containers share their enclosing sibling group,
 * as do children whose parent is outside the exported range.
 */
export function groupBlocksForExport(
	state: DocumentState,
	handles: Iterable<BlockHandle>,
): Map<string | null, BlockHandle[]> {
	const groups = new Map<string | null, BlockHandle[]>([[null, []]]);
	const owners = new Map<string, string>();
	for (const handle of handles) {
		const owner = owners.get(handle.id) ?? null;
		const siblings = groups.get(owner);
		if (siblings) siblings.push(handle);
		else groups.set(owner, [handle]);

		const childOwner = handle.type === "blockquote" || isListItemType(handle.type)
			? handle.id
			: owner;
		if (childOwner !== null) {
			for (const childId of state.childrenOf(handle.id)) {
				owners.set(childId, childOwner);
			}
		}
	}
	return groups;
}

export function buildTableChildren(handle: BlockHandle): Block[] | undefined {
	const table = handle.as("table");
	const rowCount = table?.tableRowCount() ?? 0;
	if (rowCount === 0) return undefined;
	const colCount = table?.tableColumnCount() ?? 0;

	const rows: Block[] = [];
	for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
		const cells: Block[] = [];
		for (let columnIndex = 0; columnIndex < colCount; columnIndex++) {
			const cell = table?.tableCell(rowIndex, columnIndex);
			cells.push({
				id: cell?.id ?? `${rowIndex}-${columnIndex}`,
				type: "__table_cell",
				props: {},
				content: cell?.textContent() ?? "",
			});
		}
		rows.push({
			id: `row-${rowIndex}`,
			type: "__table_row",
			props: {},
			children: cells,
		});
	}
	return rows;
}
