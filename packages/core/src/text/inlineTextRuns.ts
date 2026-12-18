import type {
	BlockHandle,
	InlineDelta,
	TableCellHandle,
} from "@input/pen-types";

function isDeletion(attributes: InlineDelta["attributes"]): boolean {
	const suggestion = attributes?.suggestion as
		{ action?: string } | undefined;
	return suggestion?.action === "delete";
}

export function textFromDeltas(
	deltas: readonly {
		insert: unknown;
		attributes?: InlineDelta["attributes"];
	}[],
	resolved = false,
): string {
	let text = "";
	for (const { insert, attributes } of deltas) {
		if (
			typeof insert === "string" &&
			!(resolved && isDeletion(attributes))
		) {
			text += insert;
		}
	}
	return text;
}

/**
 * Text a literal or pattern may match, with its start in logical coordinates.
 * Adjacent formatting runs stay together. An inline atom separates matches,
 * even when a pattern would also consume a U+FFFC placeholder. In resolved
 * mode a pending deletion also separates matches and still occupies space.
 */
export function getInlineTextRuns(
	block: BlockHandle | TableCellHandle,
	options?: { resolved?: boolean },
): Array<{ from: number; text: string }> {
	const runs: Array<{ from: number; text: string }> = [];
	let from = 0;
	let text = "";
	for (const { insert, attributes } of block.inlineDeltas()) {
		if (
			typeof insert === "string" &&
			!(options?.resolved && isDeletion(attributes))
		) {
			text += insert;
			continue;
		}
		if (text) runs.push({ from, text });
		from += text.length + (typeof insert === "string" ? insert.length : 1);
		text = "";
	}
	if (text) runs.push({ from, text });
	return runs;
}
