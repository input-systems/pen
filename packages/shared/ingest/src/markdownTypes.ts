import type { PendingBlock } from "@input/pen-core";
import type { MarkdownNode } from "@input/pen-types";

export interface InlineMark {
  type: string;
  props?: Record<string, unknown>;
  start: number;
  end: number;
}

export type { PendingBlock };

export interface MdastNode extends MarkdownNode {
  children?: MdastNode[];
  /** Footnote reference/definition label (GFM). */
  identifier?: string;
  label?: string | null;
}

export interface MdastRoot {
  type: "root";
  children: MdastNode[];
}

export interface MdastList extends MdastNode {
  type: "list";
  ordered?: boolean;
  start?: number | null;
  children: MdastListItem[];
}

export interface MdastListItem extends MdastNode {
  type: "listItem";
  checked?: boolean | null;
}

export interface MdastTable extends MdastNode {
  type: "table";
  align?: Array<"left" | "center" | "right" | null>;
  children: MdastTableRow[];
}

export interface MdastTableRow extends MdastNode {
  type: "tableRow";
  children: MdastTableCell[];
}

export interface MdastTableCell extends MdastNode {
  type: "tableCell";
}
