import type {
	ApplyOptions,
	BlockHandle,
	DocumentOp,
	Editor,
	InlineDelta,
	SpliceTextOp,
	StructuralOriginTag,
} from "@input/pen-types";

export function spliceInsertOp(
	blockId: string,
	offset: number,
	text: string,
	marks?: Record<string, unknown | null>,
): SpliceTextOp {
	return {
		type: "splice-text",
		blockId,
		from: offset,
		to: offset,
		insert: text,
		...(marks ? { marks } : {}),
	};
}

export function spliceDeleteOp(
	blockId: string,
	offset: number,
	length: number,
): SpliceTextOp {
	return {
		type: "splice-text",
		blockId,
		from: offset,
		to: offset + length,
		insert: "",
	};
}

export function spliceInsertsFromDeltas(
	blockId: string,
	from: number,
	deltas: readonly InlineDelta[],
): DocumentOp[] {
	if (deltas.length === 0) {
		return [];
	}
	const ops: DocumentOp[] = [];
	let offset = from;
	for (const delta of deltas) {
		if (typeof delta.insert === "string") {
			if (delta.insert.length === 0) {
				continue;
			}
			ops.push({
				type: "splice-text",
				blockId,
				from: offset,
				to: offset,
				insert: delta.insert,
				marks: delta.attributes ?? {},
			});
			offset += delta.insert.length;
			continue;
		}
		ops.push({
			type: "splice-text",
			blockId,
			from: offset,
			to: offset,
			insert: {
				nodeType: delta.insert.type,
				props: { ...delta.insert.props },
			},
		});
		// Splice marks apply only to strings. Restore attributes on the moved atom.
		if (delta.attributes && Object.keys(delta.attributes).length) {
			ops.push({
				type: "format-text",
				blockId,
				from: offset,
				to: offset + 1,
				marks: delta.attributes,
			});
		}
		offset += 1;
	}
	return ops;
}

export function buildSplitBlockRecipe(options: {
	block: BlockHandle;
	offset: number;
	newBlockId: string;
	newBlockType?: string;
}): { ops: DocumentOp[]; structural: StructuralOriginTag } {
	const { block, offset, newBlockId, newBlockType } = options;
	const length = block.length();
	const sliced = sliceInlineDeltas(block.inlineDeltas(), offset);
	const ops: DocumentOp[] = [
		{
			type: "insert-block",
			blockId: newBlockId,
			blockType: newBlockType ?? block.type,
			props: block.props.parentId
				? { parentId: block.props.parentId }
				: {},
			position: { after: block.id },
		},
	];
	if (offset < length) {
		ops.push(spliceDeleteOp(block.id, offset, length - offset));
	}
	ops.push(...spliceInsertsFromDeltas(newBlockId, 0, sliced));
	return {
		ops,
		structural: {
			kind: "split",
			blockId: block.id,
			newBlockId,
			offset,
		},
	};
}

export function buildMergeBlocksRecipe(options: {
	target: BlockHandle;
	source: BlockHandle;
}): { ops: DocumentOp[]; structural: StructuralOriginTag } {
	const { target, source } = options;
	const join = target.length();
	const ops: DocumentOp[] = [
		...spliceInsertsFromDeltas(target.id, join, source.inlineDeltas()),
		{ type: "delete-block", blockId: source.id },
	];
	return {
		ops,
		structural: {
			kind: "merge",
			targetBlockId: target.id,
			sourceBlockId: source.id,
		},
	};
}

export function applySplitBlock(
	editor: Editor,
	options: {
		blockId: string;
		offset: number;
		newBlockId: string;
		newBlockType?: string;
		applyOptions?: ApplyOptions;
	},
): void {
	const block = editor.getBlock(options.blockId);
	if (!block) {
		return;
	}
	const recipe = buildSplitBlockRecipe({
		block,
		offset: options.offset,
		newBlockId: options.newBlockId,
		newBlockType: options.newBlockType,
	});
	editor.apply(recipe.ops, {
		...options.applyOptions,
		structural: recipe.structural,
	});
}

export function applyMergeBlocks(
	editor: Editor,
	options: {
		targetBlockId: string;
		sourceBlockId: string;
		applyOptions?: ApplyOptions;
	},
): void {
	const target = editor.getBlock(options.targetBlockId);
	const source = editor.getBlock(options.sourceBlockId);
	if (!target || !source) {
		return;
	}
	const recipe = buildMergeBlocksRecipe({ target, source });
	editor.apply(recipe.ops, {
		...options.applyOptions,
		structural: recipe.structural,
	});
}

/** Slice in caret coordinates, keeping each inline atom and its marks as one unit. */
export function sliceInlineDeltas(
	deltas: readonly InlineDelta[],
	from: number,
	to = Number.POSITIVE_INFINITY,
): InlineDelta[] {
	const result: InlineDelta[] = [];
	if (to <= from) return result;
	let offset = 0;
	for (const delta of deltas) {
		if (offset >= to) break;
		const start = offset;
		offset += typeof delta.insert === "string" ? delta.insert.length : 1;
		if (offset <= from) continue;
		if (typeof delta.insert !== "string") {
			result.push(delta);
			continue;
		}
		const insert = delta.insert.slice(
			Math.max(0, from - start),
			to - start,
		);
		if (insert) result.push({ ...delta, insert });
	}
	return result;
}
