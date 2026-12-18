import { useState, useRef, useEffect } from "react";
import {
	foldAndNormalize,
	resolveSuggestionMenuTarget,
	localeFacet,
	orderSlashMenuItemsByGroup,
} from "@input/pen-core";
import type {
	BlockDisplay,
	BlockSchema,
	DocumentOp,
	Editor,
} from "@input/pen-types";
import { generateId } from "@input/pen-types";
import {
	displayCatalogForEditor,
	resolveSlashMenuTitle,
} from "../utils/displayCopy";
import { getAttachedFieldEditor } from "../utils/fieldEditor";
import { getConvertBlockOps } from "@input/pen-dom/field-editor/commands";
import { getInsertSiblingBlockOp } from "../utils/parentIdTree";
import { shouldShowBlockInDefaultMenus } from "../utils/flowCapabilities";
import {
	getStarterTableProps,
	getTableActivationTarget,
	createDefaultTableColumns,
} from "../utils/tableDefaults";

export interface SlashMenuState {
	open: boolean;
	query: string;
	items: Array<{ type: string; display: BlockDisplay }>;
	selectedIndex: number;
	target?: SlashMenuTarget | null;
}

export interface SlashMenuTarget {
	blockId: string;
	startOffset: number;
	endOffset: number;
	query: string;
}

export interface SlashMenuActions {
	setQuery: (q: string) => void;
	select: (index: number) => void;
	confirm: (index?: number) => boolean;
	dismiss: () => void;
}

export function useSlashMenu(
	editor: Editor,
): SlashMenuState & SlashMenuActions {
	const [state, setState] = useState<SlashMenuState>(getClosedSlashMenuState);
	const editorRef = useRef(editor);
	editorRef.current = editor;

	const allDisplays = editor.schema.allBlockDisplays();
	const allDisplaysRef = useRef(allDisplays);
	allDisplaysRef.current = allDisplays;

	useEffect(() => {
		const syncSlashMenu = () => {
			const target = getSlashTarget(editorRef.current);
			if (!target) {
				setState((prev) =>
					prev.open ? getClosedSlashMenuState() : prev,
				);
				return;
			}

			const items = filterItems(
				allDisplaysRef.current,
				target.query,
				editorRef.current,
			);
			setState((prev) => ({
				open: true,
				query: target.query,
				items,
				selectedIndex:
					items.length === 0
						? 0
						: Math.min(prev.selectedIndex, items.length - 1),
				target,
			}));
		};

		syncSlashMenu();
		const unsubDocument = editor.on("commit", () => syncSlashMenu());
		const unsubSelection = editor.onSelectionChange(syncSlashMenu);
		return () => {
			unsubDocument();
			unsubSelection();
		};
	}, [editor]);

	const setQuery = (query: string) => {
		const filtered = filterItems(allDisplays, query, editor);
		setState((prev) => ({
			...prev,
			query,
			items: filtered,
			selectedIndex: 0,
			target: prev.target
				? {
						...prev.target,
						query,
						endOffset: prev.target.startOffset + 1 + query.length,
					}
				: prev.target,
		}));
	};

	const select = (index: number) => {
		setState((prev) => ({
			...prev,
			selectedIndex: Math.max(0, Math.min(index, prev.items.length - 1)),
		}));
	};

	const confirm = (index?: number): boolean => {
		const itemIndex = index ?? state.selectedIndex;
		const item = state.items[itemIndex];
		if (!item) return false;

		const ed = editorRef.current;
		const selection = ed.selection;

		const triggerRange = getSlashTarget(ed);
		if (
			selection?.type !== "text" ||
			(state.target && triggerRange?.blockId !== state.target.blockId)
		) {
			setState(getClosedSlashMenuState());
			return false;
		}
		const blockId = selection.anchor.blockId;
		const block = ed.getBlock(blockId);
		if (!block) return false;

		let insertedOrConvertedBlockId: string;
		// The trigger is consumed on confirmation. Preserve any other content.
		const triggerLength = triggerRange
			? triggerRange.endOffset - triggerRange.startOffset
			: 0;
		const lengthOutsideTrigger = block.length() - triggerLength;
		const isTableInsert = item.type === "table";
		const tableActivationTarget = isTableInsert
			? getTableActivationTarget(undefined)
			: null;
		const tableProps = isTableInsert ? getStarterTableProps() : undefined;

		const ops: DocumentOp[] = [];
		if (triggerRange && triggerLength > 0) {
			ops.push({
				type: "splice-text",
				blockId,
				from: triggerRange.startOffset,
				to: triggerRange.endOffset,
				insert: "",
			});
		}

		if (lengthOutsideTrigger === 0) {
			if (block.type !== item.type) {
				ops.push(
					...getConvertBlockOps(ed, {
						blockId,
						newType: item.type,
						newProps: tableProps,
					}),
				);
			}
			insertedOrConvertedBlockId = blockId;
		} else {
			const newBlockId = generateId();
			ops.push(
				getInsertSiblingBlockOp(ed, {
					siblingBlockId: blockId,
					blockId: newBlockId,
					blockType: item.type,
					props: tableProps ?? {},
				}),
			);
			insertedOrConvertedBlockId = newBlockId;
		}

		if (ops.length > 0) {
			ed.apply(ops, { origin: "user", undoGroup: true });
		}

		if (isTableInsert && tableActivationTarget) {
			const defaultCols = createDefaultTableColumns(2);
			ed.apply(
				[
					{
						type: "set-props",
						blockId: insertedOrConvertedBlockId,
						props: { columns: defaultCols },
					},
				],
				{ origin: "user", undoGroup: true },
			);
			// The table attaches this cell when its surface mounts.
			const fieldEditor = getAttachedFieldEditor(ed);
			fieldEditor?.activateCell?.(
				insertedOrConvertedBlockId,
				tableActivationTarget.row,
				tableActivationTarget.col,
			);
		}

		setState(getClosedSlashMenuState());
		return true;
	};

	const dismiss = () => {
		setState(getClosedSlashMenuState());
	};

	return { ...state, setQuery, select, confirm, dismiss };
}

function getSlashTarget(editor: Editor): SlashMenuTarget | null {
	const target = resolveSuggestionMenuTarget(editor, {
		char: "/",
		boundary: "block-start",
		allowSpaces: true,
	});
	if (!target) return null;
	const { blockId, startOffset, endOffset, query } = target;
	return { blockId, startOffset, endOffset, query };
}

function getClosedSlashMenuState(): SlashMenuState {
	return {
		open: false,
		query: "",
		items: [],
		selectedIndex: 0,
		target: null,
	};
}

function filterItems(
	displays: readonly (BlockSchema & {
		display: BlockDisplay;
	})[],
	query: string,
	editor: Editor,
): Array<{ type: string; display: BlockDisplay }> {
	const visibleDisplays = displays.filter((display) =>
		shouldShowBlockInDefaultMenus(editor.documentProfile, display),
	);

	if (!query) {
		return orderSlashMenuItemsByGroup(
			visibleDisplays.map((d) => ({
				type: d.type,
				display: d.display,
			})),
		);
	}

	const locale = editor.facet(localeFacet);
	const catalog = displayCatalogForEditor(editor);
	const foldedQuery = foldAndNormalize(query, locale);
	const matches = visibleDisplays
		.filter((d) => {
			const title = foldAndNormalize(
				resolveSlashMenuTitle(d.type, d.display.title, catalog),
				locale,
			);
			const desc = foldAndNormalize(d.display.description ?? "", locale);
			const aliases = d.display.aliases ?? [];
			return (
				title.includes(foldedQuery) ||
				desc.includes(foldedQuery) ||
				aliases.some((alias) =>
					foldAndNormalize(alias, locale).includes(foldedQuery),
				)
			);
		})
		.sort((a: (typeof displays)[number], b: (typeof displays)[number]) => {
			const aPos = foldAndNormalize(
				resolveSlashMenuTitle(a.type, a.display.title, catalog),
				locale,
			).indexOf(foldedQuery);
			const bPos = foldAndNormalize(
				resolveSlashMenuTitle(b.type, b.display.title, catalog),
				locale,
			).indexOf(foldedQuery);
			return aPos - bPos;
		})
		.map((d) => ({ type: d.type, display: d.display }));

	// grouping after the relevance sort keeps the closest match at index 0,
	// because its group is the first group to appear.
	return orderSlashMenuItemsByGroup(matches);
}
