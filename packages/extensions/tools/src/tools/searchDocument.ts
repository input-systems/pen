import { findLiteralTextRanges, getInlineTextRuns } from "@input/pen-core";
import type { Editor, ToolDefinition } from "@input/pen-types";
import {
	DEFAULT_SEARCH_MAX_RESULTS,
	MAX_TOOL_RESULT_LIMIT,
	normalizeToolResultLimit,
} from "../constants/toolSchemas";
import { listDocumentBlockHandles } from "../utils/documentContext";
import { resolveEditorLocale } from "../utils/editorLocale";

export function searchDocumentTool(editor: Editor): ToolDefinition {
	return {
		name: "search_document",
		description: "Search for text in the document.",
		mutating: false,
		inputSchema: {
			type: "object",
			required: ["query"],
			properties: {
				query: { type: "string", minLength: 1 },
				caseSensitive: { type: "boolean" },
				maxResults: {
					type: "number",
					default: DEFAULT_SEARCH_MAX_RESULTS,
					minimum: 1,
					maximum: MAX_TOOL_RESULT_LIMIT,
				},
			},
		},
		handler: async (input: unknown) => {
			const opts = input as {
				query: string;
				caseSensitive?: boolean;
				maxResults?: number;
			};
			const query = opts.query.trim();
			if (query.length === 0) {
				throw new Error("search_document query must be non-empty.");
			}
			const caseSensitive = opts.caseSensitive ?? false;
			const maxResults = normalizeToolResultLimit(
				opts.maxResults,
				DEFAULT_SEARCH_MAX_RESULTS,
			);
			const results: Array<{
				blockId: string;
				offset: number;
				length: number;
				snippet: string;
			}> = [];

			const locale = resolveEditorLocale(editor);
			const options = { locale, caseSensitive, overlap: true };
			for (const handle of listDocumentBlockHandles(editor)) {
				for (const run of getInlineTextRuns(handle, {
					resolved: true,
				})) {
					for (const { from, to } of findLiteralTextRanges(
						run.text,
						query,
						options,
					)) {
						results.push({
							blockId: handle.id,
							offset: run.from + from,
							length: to - from,
							snippet: run.text.slice(
								Math.max(0, from - 30),
								to + 30,
							),
						});
						if (results.length >= maxResults) return results;
					}
				}
			}
			return results;
		},
	};
}
