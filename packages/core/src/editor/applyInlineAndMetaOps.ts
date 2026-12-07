import type {
	AppOp,
	DocumentOp,
	FormatTextOp,
	GridOp,
	InlineInsert,
	SetMetaOp,
	SpliceTextOp,
} from "@input/pen-types";
import {
	type CRDTInlineTextLike,
	type CRDTTextLike,
	type CRDTUnknownMap,
	getCellText,
	getTableContent,
} from "./crdtShapes";
import type { ApplyPipelineDocumentAccess } from "./applyPipelineContext";
import { rejectedOwnPropKeys } from "./rejectedOwnKeys";
import {
	createMutableMap,
	getInlineTextContent,
	getMutableAppMap,
	getMutableBlockMap,
	getOrCreateMapProp,
	getTextContent,
	gridForBlock,
} from "./applySharedHelpers";

type MutableMap = CRDTUnknownMap & { delete(key: string): void };

function embedRecordFromAtom(atom: {
	nodeType: string;
	props: Record<string, unknown>;
}): Record<string, unknown> {
	const embed = Object.create(null) as Record<string, unknown>;
	if (atom.props) {
		for (const key of Object.keys(atom.props)) {
			embed[key] = atom.props[key];
		}
	}
	// SCH1: `type` is the embed discriminator, not a host prop.
	embed.type = atom.nodeType;
	return embed;
}

function flattenInsert(
	insert: InlineInsert | readonly InlineInsert[],
): InlineInsert[] {
	if (Array.isArray(insert)) {
		return [...insert];
	}
	return [insert as InlineInsert];
}

function resolveBlockText(
	pipeline: ApplyPipelineDocumentAccess,
	blockId: string,
): { blockMap: MutableMap; content: CRDTTextLike } | null {
	const blockMap = getMutableBlockMap(pipeline, blockId);
	if (!blockMap) return null;
	const content = getTextContent(pipeline, blockMap);
	if (!content) return null;
	return { blockMap, content };
}

function resolveCellText(
	pipeline: ApplyPipelineDocumentAccess,
	blockId: string,
	cell: { row: number; col: number },
	forInsert: boolean,
): CRDTTextLike | null {
	const blockMap = getMutableBlockMap(pipeline, blockId);
	if (!blockMap) return null;
	const tableContent = getTableContent(blockMap);
	if (!tableContent) return null;
	if (forInsert) {
		const grid = gridForBlock(pipeline, blockMap, blockId);
		return grid?.ensureCellText(tableContent.get(cell.row), cell.col) ?? null;
	}
	return getCellText(tableContent.get(cell.row), cell.col);
}

function emitClamped(
	pipeline: ApplyPipelineDocumentAccess,
	op: SpliceTextOp | FormatTextOp,
	from: number,
	to: number,
): void {
	pipeline._emitter.emit("diagnostic", {
		code: "op-clamped",
		level: "warn",
		source: "apply",
		message: `apply: clamped ${op.type} offsets to [${from}, ${to}]`,
		op,
	});
}

function clampRange(
	pipeline: ApplyPipelineDocumentAccess,
	op: SpliceTextOp | FormatTextOp,
	length: number,
	from: number,
	to: number,
): { from: number; to: number } {
	const nextFrom = Math.max(0, Math.min(from, length));
	const nextTo = Math.max(nextFrom, Math.min(to, length));
	if (nextFrom !== from || nextTo !== to) {
		emitClamped(pipeline, op, nextFrom, nextTo);
	}
	return { from: nextFrom, to: nextTo };
}

function insertItems(
	pipeline: ApplyPipelineDocumentAccess,
	content: CRDTTextLike,
	offset: number,
	items: readonly InlineInsert[],
	marks: Record<string, unknown | null> | undefined,
	op: SpliceTextOp,
): boolean {
	let pos = offset;
	const resolvedMarks = marks ? resolveMarks(pipeline, marks) : undefined;
	for (const item of items) {
		if (typeof item === "string") {
			if (item.length === 0) {
				continue;
			}
			content.insert(pos, item, resolvedMarks);
			pos += item.length;
			continue;
		}
		const rejectedKeys = rejectedOwnPropKeys(item.props);
		if (rejectedKeys.length > 0) {
			pipeline._emitter.emit("diagnostic", {
				code: "PEN_APPLY_009",
				level: "warn",
				source: "apply",
				message: `apply: rejected prototype keys in splice-text atom props (${rejectedKeys.join(", ")})`,
				remediation:
					"Remove __proto__, constructor, and prototype own keys from op props.",
				op,
			});
			return false;
		}
		const inline = content as CRDTInlineTextLike;
		if (typeof inline.insertEmbed !== "function") {
			return false;
		}
		inline.insertEmbed(pos, embedRecordFromAtom(item));
		pos += 1;
	}
	return true;
}

export function spliceText(
	pipeline: ApplyPipelineDocumentAccess,
	op: SpliceTextOp,
): string[] {
	const items = flattenInsert(op.insert);
	const insertingAnything = items.some((item) =>
		typeof item === "string" ? item.length > 0 : true,
	);

	if (op.cell) {
		const content = resolveCellText(
			pipeline,
			op.blockId,
			op.cell,
			insertingAnything,
		);
		if (!content) return [];
		const range = clampRange(pipeline, op, content.length, op.from, op.to);
		if (range.to > range.from) {
			content.delete(range.from, range.to - range.from);
		}
		if (insertingAnything) {
			insertItems(pipeline, content, range.from, items, op.marks, op);
		}
		return [op.blockId];
	}

	const resolved = resolveBlockText(pipeline, op.blockId);
	if (!resolved) return [];
	const { content } = resolved;

	const range = clampRange(pipeline, op, content.length, op.from, op.to);
	if (range.to > range.from) {
		content.delete(range.from, range.to - range.from);
	}
	if (insertingAnything) {
		if (items.length === 1 && typeof items[0] === "object") {
			const inline = getInlineTextContent(pipeline, resolved.blockMap);
			if (!inline) return [];
			insertItems(pipeline, inline, range.from, items, op.marks, op);
		} else {
			insertItems(pipeline, content, range.from, items, op.marks, op);
		}
	}
	return [op.blockId];
}

/**
 * The `format-text` ops right after `ops[index]`, a `splice-text` writing a
 * plain string into a block's text, that format only inside the inserted
 * range: the shape every importer emits per block (text, then its marks).
 */
export function formatsWithinSplice(
	ops: readonly DocumentOp[],
	index: number,
): FormatTextOp[] {
	const splice = ops[index]!;
	if (
		splice.type !== "splice-text" ||
		splice.cell ||
		splice.marks !== undefined ||
		typeof splice.insert !== "string" ||
		splice.from !== 0 ||
		splice.to !== 0
	) {
		return [];
	}
	const end = splice.insert.length;
	const formats: FormatTextOp[] = [];
	for (let next = index + 1; next < ops.length; next += 1) {
		const op = ops[next]!;
		if (
			op.type !== "format-text" ||
			op.blockId !== splice.blockId ||
			op.cell ||
			op.to > end
		) {
			break;
		}
		formats.push(op);
	}
	return formats;
}

/**
 * Writes `splice` and the `formats` that follow it as one sequence of
 * attributed inserts when the block's text is empty and the formats are in
 * order and do not overlap (the shape importers emit: text, then one range
 * per marked run), so the text is stored already marked instead of inserted
 * and then split at every mark boundary. The stored text, its marks with
 * their key order, the commit's delta and its summary are the ones the ops
 * write one by one. Returns false, writing nothing, otherwise: an insert into
 * non-empty text inherits the marks before it, and overlapping ranges leave a
 * mark order that depends on how the ranges were applied.
 */
export function spliceTextWithFormats(
	pipeline: ApplyPipelineDocumentAccess,
	splice: SpliceTextOp,
	formats: readonly FormatTextOp[],
): boolean {
	const resolved = resolveBlockText(pipeline, splice.blockId);
	if (!resolved || resolved.content.length !== 0) return false;
	const delta = disjointFormatDelta(splice.insert as string, formats);
	if (!delta) return false;
	const content = resolved.content;
	if (typeof content.applyDelta === "function") {
		content.applyDelta(delta);
		return true;
	}
	let at = 0;
	for (const segment of delta) {
		content.insert(at, segment.insert, segment.attributes);
		at += segment.insert.length;
	}
	return true;
}

type AttributedInsert = { insert: string; attributes: Record<string, unknown> };

/** A format's marks as insert attributes; `null` (remove) has nothing to remove in new text. */
function marksAsAttributes(
	marks: Record<string, unknown | null>,
): Record<string, unknown> {
	const attributes: Record<string, unknown> = {};
	for (const key of Object.keys(marks)) {
		const value = marks[key];
		if (value !== null) attributes[key] = value;
	}
	return attributes;
}

/**
 * The text as attributed segments when the formats are in order and do not
 * overlap; null otherwise. Neighbouring segments with equal marks are one
 * segment: formatting a range next to an equal one extends that run rather
 * than opening another.
 */
function disjointFormatDelta(
	text: string,
	formats: readonly FormatTextOp[],
): AttributedInsert[] | null {
	const delta: AttributedInsert[] = [];
	const push = (insert: string, attributes: Record<string, unknown>): void => {
		const previous = delta[delta.length - 1];
		if (previous && sameAttributes(previous.attributes, attributes)) {
			previous.insert += insert;
		} else {
			delta.push({ insert, attributes });
		}
	};
	let at = 0;
	for (const format of formats) {
		if (format.from < at) return null;
		if (format.to === format.from) continue;
		if (format.from > at) push(text.slice(at, format.from), {});
		push(text.slice(format.from, format.to), marksAsAttributes(format.marks));
		at = format.to;
	}
	if (at < text.length) push(text.slice(at), {});
	return delta;
}

/**
 * Whether two runs carry the same marks as the CRDT compares them when a
 * range is formatted next to a run: a value is equal when identical, or when
 * both are objects with the same keys and identical values. Two deep-equal
 * nested values are different marks to it, so they stay separate runs here.
 */
function sameAttributes(
	left: Record<string, unknown>,
	right: Record<string, unknown>,
): boolean {
	const keys = Object.keys(left);
	if (keys.length !== Object.keys(right).length) return false;
	for (const key of keys) {
		if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
		if (!sameMarkValue(left[key], right[key])) return false;
	}
	return true;
}

function sameMarkValue(left: unknown, right: unknown): boolean {
	if (left === right) return true;
	if (
		typeof left !== "object" ||
		typeof right !== "object" ||
		left === null ||
		right === null
	) {
		return false;
	}
	const leftRecord = left as Record<string, unknown>;
	const rightRecord = right as Record<string, unknown>;
	const keys = Object.keys(leftRecord);
	if (keys.length !== Object.keys(rightRecord).length) return false;
	return keys.every(
		(key) =>
			Object.prototype.hasOwnProperty.call(rightRecord, key) &&
			leftRecord[key] === rightRecord[key],
	);
}

export function formatText(
	pipeline: ApplyPipelineDocumentAccess,
	op: FormatTextOp,
): string[] {
	const content = op.cell
		? resolveCellText(pipeline, op.blockId, op.cell, false)
		: resolveBlockText(pipeline, op.blockId)?.content;
	if (!content) return [];
	const range = clampRange(pipeline, op, content.length, op.from, op.to);
	if (range.to > range.from) {
		content.format(range.from, range.to - range.from, op.marks);
	}
	return [op.blockId];
}

function resolveMarks(
	pipeline: Pick<ApplyPipelineDocumentAccess, "_registry">,
	marks: Record<string, unknown | null>,
): Record<string, unknown | null> {
	const resolved: Record<string, unknown | null> = {};
	for (const [type, value] of Object.entries(marks)) {
		const schema = pipeline._registry.resolveInline(type);
		if (!schema) continue;
		resolved[type] = value;
	}
	return resolved;
}

export function applyApp(
	pipeline: ApplyPipelineDocumentAccess,
	op: AppOp,
): string[] {
	const change = op.change;
	switch (change.kind) {
		case "create": {
			const appMap = createMutableMap(pipeline);
			appMap.set("type", change.appType);
			appMap.set("placement", change.placement);
			if (change.config && Object.keys(change.config).length > 0) {
				const configMap = createMutableMap(pipeline);
				for (const [key, value] of Object.entries(change.config)) {
					configMap.set(key, value);
				}
				appMap.set("config", configMap);
			}
			pipeline.mutableApps.set(change.appId, appMap);
			return [];
		}
		case "update": {
			const appMap = getMutableAppMap(pipeline, change.appId);
			if (!appMap) return [];
			const configMap = getOrCreateMapProp(pipeline, appMap, "config");
			for (const [key, value] of Object.entries(change.patch)) {
				if (value === undefined || value === null) {
					configMap.delete(key);
				} else {
					configMap.set(key, value);
				}
			}
			return [];
		}
		case "delete": {
			pipeline.mutableApps.delete(change.appId);
			return [];
		}
		default: {
			const _exhaustive: never = change;
			return _exhaustive;
		}
	}
}

export function tableOp(
	pipeline: ApplyPipelineDocumentAccess,
	op: GridOp,
): string[] {
	const blockMap = getMutableBlockMap(pipeline, op.blockId);
	if (!blockMap) return [];
	const grid = gridForBlock(pipeline, blockMap, op.blockId);
	return grid ? grid.execute(blockMap, op) : [];
}

export function clearTableState(blockMap: MutableMap): void {
	blockMap.delete("tableContent");
	blockMap.delete("tableColumns");
}

export function getPreservedInlineDeltas(
	content: CRDTTextLike | undefined,
): Array<{ insert: string; attributes?: Record<string, unknown> }> {
	if (!content || typeof content.toDelta !== "function") {
		return [];
	}
	return content.toDelta().filter(
		(
			delta,
		): delta is {
			insert: string;
			attributes?: Record<string, unknown>;
		} => typeof delta.insert === "string",
	);
}

export function setMeta(
	pipeline: ApplyPipelineDocumentAccess,
	op: SetMetaOp,
): string[] {
	const blockMap = getMutableBlockMap(pipeline, op.blockId);
	if (!blockMap) return [];

	const metaMap = getOrCreateMapProp(pipeline, blockMap, "meta");

	if (op.data === null) {
		metaMap.delete(op.namespace);
	} else {
		metaMap.set(op.namespace, op.data);
	}

	return [op.blockId];
}
