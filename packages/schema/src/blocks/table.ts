import type { Block } from "@input/pen-types";
import {
	defineBlock,
	getTableColumnAlignment,
	prop,
	tableGrid,
} from "@input/pen-core";
import { escapeHtml } from "../escapeHtml";

function escapeMarkdownPipe(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll("|", "\\|");
}

function getTableRows(block: Block): string[][] {
  const rows: string[][] = [];
  if (!block.children) return rows;
  for (const rowBlock of block.children) {
    const cells: string[] = [];
    if (rowBlock.children) {
      for (const cellBlock of rowBlock.children) {
        cells.push(cellBlock.content ?? "");
      }
    }
    rows.push(cells);
  }
  return rows;
}

export const table = /* @__PURE__ */ defineBlock("table", {
  props: {
    hasHeaderRow: /* @__PURE__ */ prop
      .boolean()
      .default(true)
      .describe("First row is a header"),
    hasHeaderColumn: /* @__PURE__ */ prop
      .boolean()
      .default(false)
      .describe("First column is a header"),
    columnAlignments: /* @__PURE__ */ prop
      .array(/* @__PURE__ */ prop.enum(["default", "left", "center", "right"]))
      .optional()
      .default(undefined)
      .describe("Text alignment by column"),
    columnWidths: /* @__PURE__ */ prop
      .array(/* @__PURE__ */ prop.number())
      .optional()
      .describe("Column widths in pixels"),
  },
  content: "table",
  grid: tableGrid,
  fieldEditor: "table",
  authoring: {
    flowCapability: "flow-delegated",
    selectionRole: "delegated",
  },
  display: {
    title: "Table",
    description: "Data table with rows and columns",
    group: "advanced",
    aliases: ["grid", "spreadsheet"],
  },
  serialize: {
    toMarkdown: (block) => {
      const rows = getTableRows(block);
      if (rows.length === 0) return "";
      const colCount = Math.max(...rows.map((r) => r.length), 1);
      const lines: string[] = [];

      const headerRow = rows[0] ?? [];
      const headerCells = Array.from({ length: colCount }, (_, i) =>
        escapeMarkdownPipe(headerRow[i] ?? ""),
      );
      lines.push(`| ${headerCells.join(" | ")} |`);
      const separators = Array.from({ length: colCount }, (_, index) => {
        const align = getTableColumnAlignment(block.props, index);
        if (align === "left") return ":---";
        if (align === "right") return "---:";
        return align === "center" ? ":---:" : "---";
      });
      lines.push(`| ${separators.join(" | ")} |`);

      for (let r = 1; r < rows.length; r++) {
        const rowCells = Array.from({ length: colCount }, (_, i) =>
          escapeMarkdownPipe(rows[r][i] ?? ""),
        );
        lines.push(`| ${rowCells.join(" | ")} |`);
      }
      return lines.join("\n");
    },
    toHTML: (block) => {
      const rows = getTableRows(block);
      if (rows.length === 0) return "<table></table>";
      const hasHeader = block.props.hasHeaderRow as boolean;
      const colCount = Math.max(...rows.map((r) => r.length), 1);
      const parts: string[] = ["<table>"];
      const serializeAttributes = (column: number) => {
        const align = getTableColumnAlignment(block.props, column);
        return align ? ` align="${escapeHtml(align)}"` : "";
      };

      if (hasHeader && rows.length > 0) {
        parts.push("<thead><tr>");
        const headerRow = rows[0] ?? [];
        for (let c = 0; c < colCount; c++) {
          parts.push(`<th${serializeAttributes(c)}>${escapeHtml(headerRow[c] ?? "")}</th>`);
        }
        parts.push("</tr></thead>");
      }

      const bodyStart = hasHeader ? 1 : 0;
      if (bodyStart < rows.length) {
        parts.push("<tbody>");
        for (let r = bodyStart; r < rows.length; r++) {
          parts.push("<tr>");
          for (let c = 0; c < colCount; c++) {
            parts.push(`<td${serializeAttributes(c)}>${escapeHtml(rows[r][c] ?? "")}</td>`);
          }
          parts.push("</tr>");
        }
        parts.push("</tbody>");
      }

      parts.push("</table>");
      return parts.join("");
    },
  },
});
