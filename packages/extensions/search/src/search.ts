import {
	findLiteralTextRanges,
	getInlineTextRuns,
	localeFacet,
	wordRangeAt,
} from "@input/pen-core";
import type {
	BlockHandle,
	DiagnosticEvent,
	DocumentOp,
	Editor,
	TableCellHandle,
} from "@input/pen-types";
import type { SearchMatch, SearchOptions, SearchState } from "./types";

export const SEARCH_QUERY_MAX_LENGTH = 1_024;
export const SEARCH_EXECUTION_BUDGET_MS = 50;
export const SEARCH_REGEX_SEGMENT_MAX_CODE_UNITS = 64 * 1_024;
export const SEARCH_BUDGET_EXCEEDED_CODE = "search-budget-exceeded";
export const SEARCH_INVALID_PATTERN_CODE = "search-invalid-pattern";
export const DEFAULT_SEARCH_LOCALE = "en";

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
	caseSensitive: false,
	regex: false,
	wholeWord: false,
};

export function createInitialSearchState(): SearchState {
	return {
		open: false,
		query: "",
		replaceText: "",
		matches: [],
		activeIndex: -1,
		options: DEFAULT_SEARCH_OPTIONS,
	};
}

/**
 * Everything a scan needs for one query, or null when there is nothing to
 * search (empty query) or the query is invalid (reported as a diagnostic).
 */
export function createSearchExecution(
	editor: Editor,
	query: string,
	options: SearchOptions,
): SearchExecution | null {
	if (!query) {
		return null;
	}

	if (query.length > SEARCH_QUERY_MAX_LENGTH) {
		emitSearchDiagnostic(
			editor,
			SEARCH_INVALID_PATTERN_CODE,
			`Search query exceeds the ${SEARCH_QUERY_MAX_LENGTH}-character limit.`,
		);
		return null;
	}

	const regex = options.regex ? buildSearchRegex(query, options) : null;
	if (options.regex && !regex) {
		emitSearchDiagnostic(
			editor,
			SEARCH_INVALID_PATTERN_CODE,
			"Search pattern is invalid.",
		);
		return null;
	}

	return {
		query,
		options,
		locale: resolveSearchLocale(editor, options),
		regex,
		// The budget applies per scan, full or scoped.
		deadline: options.regex ? performance.now() + SEARCH_EXECUTION_BUDGET_MS : null,
	};
}

export function findDocumentMatches(
	editor: Editor,
	query: string,
	options: SearchOptions,
): SearchMatch[] {
	const execution = createSearchExecution(editor, query, options);
	if (!execution) {
		return [];
	}
	const matches: SearchMatch[] = [];
	for (const handle of editor.documentState.allBlocks()) {
		if (hasExceededDeadline(execution.deadline)) {
			emitBudgetExceeded(editor);
			return matches;
		}

		const blockResult = findMatchesInBlock(handle, execution, matches.length);
		matches.push(...blockResult.matches);
		if (blockResult.exceeded) {
			emitBudgetExceeded(editor);
			return matches;
		}
	}

	return matches;
}

/**
 * Matches in the named blocks only, keyed by block (SCALE2). A missing block
 * maps to no matches. `index` is block-local; the caller renumbers.
 */
export function findBlockMatches(
	editor: Editor,
	blockIds: Iterable<string>,
	execution: SearchExecution,
): Map<string, SearchMatch[]> {
	const byBlock = new Map<string, SearchMatch[]>();
	for (const blockId of blockIds) {
		const handle = editor.getBlock(blockId);
		if (!handle) {
			byBlock.set(blockId, []);
			continue;
		}
		if (hasExceededDeadline(execution.deadline)) {
			emitBudgetExceeded(editor);
			break;
		}
		const blockResult = findMatchesInBlock(handle, execution, 0);
		byBlock.set(blockId, blockResult.matches);
		if (blockResult.exceeded) {
			emitBudgetExceeded(editor);
			break;
		}
	}
	return byBlock;
}

export function buildSearchRegex(
	query: string,
	options: SearchOptions,
): RegExp | null {
	if (!query || query.length > SEARCH_QUERY_MAX_LENGTH) {
		return null;
	}

	// LOC4: regex-mode passthrough may contain \b/\w; search does not wrap
	// literals in ASCII word boundaries. Whole-word is a segment check.
	const pattern = options.regex ? query : escapeRegExp(query);
	const flags = options.caseSensitive ? "gu" : "giu";

	try {
		return new RegExp(pattern, flags);
	} catch {
		// invalid user pattern is not a regex.
		return null;
	}
}

export function normalizeActiveIndex(
	activeIndex: number,
	matchCount: number,
): number {
	if (matchCount === 0) {
		return -1;
	}
	if (activeIndex < 0) {
		return 0;
	}
	if (activeIndex >= matchCount) {
		return matchCount - 1;
	}
	return activeIndex;
}

export function getNextActiveIndex(
	activeIndex: number,
	matchCount: number,
): number {
	if (matchCount === 0) {
		return -1;
	}
	if (activeIndex < 0) {
		return 0;
	}
	return (activeIndex + 1) % matchCount;
}

export function getPreviousActiveIndex(
	activeIndex: number,
	matchCount: number,
): number {
	if (matchCount === 0) {
		return -1;
	}
	if (activeIndex <= 0) {
		return matchCount - 1;
	}
	return activeIndex - 1;
}

export function buildReplaceOps(
	match: SearchMatch | null,
	replaceText: string,
): DocumentOp[] {
	if (!match) {
		return [];
	}

	const target = {
		blockId: match.blockId,
		...(match.kind === "table-cell"
			? { cell: { row: match.row ?? 0, col: match.col ?? 0 } }
			: {}),
	};
	return [
		{
			type: "splice-text",
			...target,
			from: match.from,
			to: match.to,
			insert: "",
		},
		{
			type: "splice-text",
			...target,
			from: match.from,
			to: match.from,
			insert: replaceText,
		},
	];
}

export function buildReplaceAllOps(
	matches: readonly SearchMatch[],
	replaceText: string,
): DocumentOp[] {
	const matchesByTarget = new Map<string, SearchMatch[]>();
	for (const match of matches) {
		const key = getMatchTargetKey(match);
		const group = matchesByTarget.get(key);
		if (group) group.push(match);
		else matchesByTarget.set(key, [match]);
	}

	const ops: DocumentOp[] = [];
	for (const group of matchesByTarget.values()) {
		// Editing right to left keeps earlier offsets valid as the text changes.
		group.sort((left, right) => right.from - left.from);
		for (const match of group)
			ops.push(...buildReplaceOps(match, replaceText));
	}
	return ops;
}

export function revealActiveMatch(
	editor: Editor,
	match: SearchMatch | null,
): void {
	if (!match) {
		return;
	}

	if (match.kind === "block") {
		editor.selectText(match.blockId, match.from, match.to);
	} else {
		const row = match.row ?? 0;
		const col = match.col ?? 0;
		editor.selectCellRange(
			match.blockId,
			{ row, col },
			{ row, col },
		);
	}
	editor.scrollToBlock?.(match.blockId);
}

export interface SearchExecution {
	query: string;
	options: SearchOptions;
	locale: string;
	regex: RegExp | null;
	deadline: number | null;
}

type CreateMatch = (
	from: number,
	to: number,
	matchedText: string,
	index: number,
) => SearchMatch;

type RegexRange = { from: number; to: number; text: string };

const INLINE_ATOM_TEXT = "\uFFFC";

function findMatchesInBlock(
	handle: BlockHandle,
	execution: SearchExecution,
	startIndex: number,
): { matches: SearchMatch[]; exceeded: boolean } {
	const textResult = collectInlineMatches(
		handle,
		execution,
		startIndex,
		(from, to, matchedText, index) => ({
			kind: "block",
			blockId: handle.id,
			from,
			to,
			text: matchedText,
			index,
		}),
	);
	const matches = textResult.matches;
	if (textResult.exceeded) {
		return { matches, exceeded: true };
	}

	const tableResult = findMatchesInGridCells(
		handle,
		execution,
		startIndex + matches.length,
	);
	matches.push(...tableResult.matches);
	if (tableResult.exceeded) {
		return { matches, exceeded: true };
	}

	return { matches, exceeded: false };
}

function findMatchesInGridCells(
	handle: BlockHandle,
	execution: SearchExecution,
	startIndex: number,
): { matches: SearchMatch[]; exceeded: boolean } {
	const table = handle.as("table");
	if (!table) {
		return { matches: [], exceeded: false };
	}

	const matches: SearchMatch[] = [];
	const rowCount = table.tableRowCount();
	const columnCount = table.tableColumnCount();
	for (let row = 0; row < rowCount; row += 1) {
		for (let col = 0; col < columnCount; col += 1) {
			const cell = table.tableCell(row, col);
			if (!cell) continue;
			const cellText = getInlineTextRuns(cell)
				.map(({ text }) => text)
				.join("");
			const cellResult = collectInlineMatches(
				cell,
				execution,
				startIndex + matches.length,
				(from, to, matchedText, index) => ({
					kind: "table-cell",
					blockId: handle.id,
					row,
					col,
					from,
					to,
					text: matchedText,
					index,
					cellText,
				}),
			);
			matches.push(...cellResult.matches);
			if (cellResult.exceeded) return { matches, exceeded: true };
		}
	}

	return { matches, exceeded: false };
}

/** Matches in a block's or cell's inline content, in logical offsets (N1). */
function collectInlineMatches(
	target: BlockHandle | TableCellHandle,
	execution: SearchExecution,
	startIndex: number,
	createMatch: CreateMatch,
): { matches: SearchMatch[]; exceeded: boolean } {
	if (execution.regex) {
		return collectRegexMatches(
			target,
			execution.regex,
			execution,
			startIndex,
			createMatch,
		);
	}

	const matches: SearchMatch[] = [];
	for (const { text, from: offset } of getInlineTextRuns(target)) {
		matches.push(
			...collectLiteralMatches(
				text,
				execution,
				startIndex + matches.length,
				(from, to, matchedText, index) =>
					createMatch(offset + from, offset + to, matchedText, index),
			),
		);
	}
	return { matches, exceeded: false };
}

function collectRegexMatches(
	target: BlockHandle | TableCellHandle,
	regex: RegExp,
	execution: SearchExecution,
	startIndex: number,
	createMatch: CreateMatch,
): { matches: SearchMatch[]; exceeded: boolean } {
	const { text, atoms } = readLogicalText(target);
	const matches: SearchMatch[] = [];

	for (
		let segmentStart = 0;
		segmentStart < text.length;
		segmentStart += SEARCH_REGEX_SEGMENT_MAX_CODE_UNITS
	) {
		if (hasExceededDeadline(execution.deadline)) {
			return { matches, exceeded: true };
		}

		const segment = text.slice(
			segmentStart,
			segmentStart + SEARCH_REGEX_SEGMENT_MAX_CODE_UNITS,
		);
		const segmentAtoms = atoms
			.filter(
				(atom) =>
					atom >= segmentStart && atom < segmentStart + segment.length,
			)
			.map((atom) => atom - segmentStart);
		const found = findRegexRanges(
			segment,
			segmentAtoms,
			regex,
			execution.deadline,
		);
		for (const range of found.ranges) {
			const from = segmentStart + range.from;
			const to = segmentStart + range.to;
			if (
				execution.options.wholeWord &&
				!isWholeWordMatch(text, from, to, execution.locale)
			) {
				continue;
			}
			matches.push(
				createMatch(from, to, range.text, startIndex + matches.length),
			);
		}
		if (found.exceeded) {
			return { matches, exceeded: true };
		}
	}

	return { matches, exceeded: false };
}

/**
 * Regex matches in logical text that never include an inline atom (the
 * U+FFFC at each offset in `atoms`). The pattern runs over the whole text,
 * so `^` and `$` hold only at its edges, and lookarounds and `\b` see an atom
 * as an object character rather than the end of the input. When the preferred
 * match at an offset runs into an atom, the pattern is retried there on the
 * text up to and including that atom and must end before it, so `.+` still
 * matches the text between two atoms. That retry sees no text after the atom,
 * which matters only to a lookahead that reads past it. A pattern that keeps
 * running into an atom retries at every offset before it, so each retry
 * checks the search budget (SEC9).
 */
function findRegexRanges(
	text: string,
	atoms: readonly number[],
	regex: RegExp,
	deadline: number | null,
): { ranges: RegexRange[]; exceeded: boolean } {
	const ranges: RegexRange[] = [];
	const scan = new RegExp(regex.source, regex.flags);
	const beforeAtom = new RegExp(
		`(?:${regex.source})(?=[^])`,
		`${regex.flags}y`,
	);
	const nextAtom = atomCursor(atoms, text.length);
	let match: RegExpExecArray | null;

	while ((match = scan.exec(text)) !== null) {
		const from = match.index;
		const atom = nextAtom(from);
		let kept: string | null = match[0];
		if (from + kept.length > atom) {
			if (hasExceededDeadline(deadline)) {
				return { ranges, exceeded: true };
			}
			kept = matchBeforeAtom(beforeAtom, text, from, atom);
		}
		if (kept !== null) {
			ranges.push({ from, to: from + kept.length, text: kept });
		}
		// An empty match steps over a whole code point; stepping into a
		// surrogate pair would find the same empty match again.
		scan.lastIndex = kept
			? from + kept.length
			: nextCodePointOffset(text, from);
	}

	return { ranges, exceeded: false };
}

/** The first atom offset at or after each increasing `from`, else `end`. */
function atomCursor(
	atoms: readonly number[],
	end: number,
): (from: number) => number {
	let index = 0;
	return (from) => {
		while ((atoms[index] ?? end) < from) index += 1;
		return atoms[index] ?? end;
	};
}

/** The pattern's match at `from` that ends before the atom at `atom`. */
function matchBeforeAtom(
	beforeAtom: RegExp,
	text: string,
	from: number,
	atom: number,
): string | null {
	beforeAtom.lastIndex = from;
	return beforeAtom.exec(text.slice(0, atom + 1))?.[0] ?? null;
}

/** Inline content with one U+FFFC per atom, plus each atom's offset. */
function readLogicalText(target: BlockHandle | TableCellHandle): {
	text: string;
	atoms: number[];
} {
	let text = "";
	const atoms: number[] = [];
	for (const { insert } of target.inlineDeltas()) {
		if (typeof insert === "string") {
			text += insert;
			continue;
		}
		atoms.push(text.length);
		text += INLINE_ATOM_TEXT;
	}
	return { text, atoms };
}

function nextCodePointOffset(text: string, offset: number): number {
	const codePoint = text.codePointAt(offset);
	return offset + (codePoint !== undefined && codePoint > 0xffff ? 2 : 1);
}

function collectLiteralMatches(
	text: string,
	execution: SearchExecution,
	startIndex: number,
	createMatch: (
		from: number,
		to: number,
		matchedText: string,
		index: number,
	) => SearchMatch,
): SearchMatch[] {
	const matches: SearchMatch[] = [];
	const ranges = findLiteralTextRanges(text, execution.query, {
		locale: execution.locale,
		caseSensitive: execution.options.caseSensitive,
	});

	for (const range of ranges) {
		if (
			execution.options.wholeWord &&
			!isWholeWordMatch(text, range.from, range.to, execution.locale)
		) {
			continue;
		}

		matches.push(
			createMatch(
				range.from,
				range.to,
				text.slice(range.from, range.to),
				startIndex + matches.length,
			),
		);
	}

	return matches;
}

function getMatchTargetKey(match: SearchMatch): string {
	if (match.kind === "block") {
		return `block:${match.blockId}`;
	}
	return `table:${match.blockId}:${match.row ?? -1}:${match.col ?? -1}`;
}

function resolveSearchLocale(editor: Editor, options: SearchOptions): string {
	return options.locale ?? editor.facet(localeFacet);
}

function isWordSegmentBoundary(
	text: string,
	offset: number,
	locale: string,
): boolean {
	if (offset <= 0 || offset >= text.length) {
		return true;
	}

	const range = wordRangeAt(text, offset, locale);
	if (!range) {
		return true;
	}

	return offset === range.start || offset === range.end;
}

function isWholeWordMatch(
	text: string,
	from: number,
	to: number,
	locale: string,
): boolean {
	return (
		isWordSegmentBoundary(text, from, locale) &&
		isWordSegmentBoundary(text, to, locale)
	);
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasExceededDeadline(deadline: number | null): boolean {
	return deadline !== null && performance.now() >= deadline;
}

function emitBudgetExceeded(editor: Editor): void {
	emitSearchDiagnostic(
		editor,
		SEARCH_BUDGET_EXCEEDED_CODE,
		"Search stopped after the execution budget was exceeded.",
	);
}

function emitSearchDiagnostic(
	editor: Editor,
	code: string,
	message: string,
): void {
	const event: DiagnosticEvent = {
		code,
		level: "warn",
		source: "search",
		extension: "search",
		message,
	};
	editor.internals.emit("diagnostic", event);
}
