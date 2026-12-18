import type {
  DocumentProfile,
  FlowBlockCapability,
  TableColumnSchema,
} from "@input/pen-types";

export type StructuredTargetKind = "block" | "table";
export type TargetEditability = "editable" | "read-only" | "unsupported";

interface BaseTargetDescriptor {
  kind: StructuredTargetKind;
  blockId: string;
  blockType: string;
  documentProfile: DocumentProfile;
  editability: TargetEditability;
}

export interface BlockTargetDescriptor extends BaseTargetDescriptor {
  kind: "block";
  flowCapability: FlowBlockCapability | null;
  supportsTextContent: boolean;
  supportsChildren: boolean;
  propSchemaKeys: string[];
}

export interface TableTargetDescriptor extends BaseTargetDescriptor {
  kind: "table";
  rowCount: number;
  columnCount: number;
  columns: TableColumnSchema[];
}

export type StructuredTargetDescriptor =
  | BlockTargetDescriptor
  | TableTargetDescriptor;
