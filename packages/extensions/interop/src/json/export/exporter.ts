import {
  type BlockHandle,
  type Exporter,
  type ExportOptions,
  type Editor,
  type InlineDelta,
} from "@input/pen-types";
import type {
  PenBlockJSON,
  PenDocumentJSON,
  PenInlineContentJSON,
  PenInlineSegmentJSON,
  PenJsonExportExtraOptions,
  PenMarkJSON,
} from "./types";
import { PEN_DOCUMENT_JSON_VERSION } from "./schema";

export const jsonExporter: Exporter<
  PenDocumentJSON,
  PenJsonExportExtraOptions
> = {
  name: "json",
  mimeType: "application/json",
  fileExtension: ".json",

  export(
    editor: Editor,
    options?: ExportOptions<PenJsonExportExtraOptions>,
  ): PenDocumentJSON {
    return exportEditorToJson(editor, options);
  },
};

export function exportEditorToJson(
  editor: Editor,
  options?: ExportOptions<PenJsonExportExtraOptions>,
): PenDocumentJSON {
  const blocks = [...editor.documentState.allBlocks()]
    .filter((handle) => isTopLevel(editor, handle.id))
    .map((handle) => serializeBlock(editor, handle));

  return {
    version: PEN_DOCUMENT_JSON_VERSION,
    ...(options?.includeMetadata && options.extra?.metadata
      ? { metadata: options.extra.metadata }
      : {}),
    blocks,
  };
}

/**
 * Top level as `handle.parent === null` decides it — no parent, or a
 * `parentId` naming no stored block — read from the document state's parent
 * index. `handle.parent` scans every block map for a children array listing
 * the id, which made an export of n blocks O(n²).
 */
function isTopLevel(editor: Editor, blockId: string): boolean {
  const parentId = editor.documentState.parentOf(blockId);
  return parentId === null || editor.getBlock(parentId) === null;
}

/**
 * The child handles in `handle.children` order — `parentId` children (in
 * `blockOrder` order), then the `children` array — read from the document
 * state's child index rather than `handle.children`, which scans the whole
 * `blockOrder` for every block. A `parentId` child is one `blockOrder` holds
 * (the only place `handle.children` looks for one); a child that names the
 * parent in `parentId` but lives in its `children` array is an array child.
 * The index lists array children and `parentId` children, so a `parentId`
 * child in neither `blockOrder` nor an array (already inconsistent) is kept
 * under its parent here, where `handle.children` dropped it.
 */
function childHandles(editor: Editor, handle: BlockHandle): BlockHandle[] {
  const childIds = editor.documentState.childrenOf(handle.id);
  if (childIds.length === 0) {
    return [];
  }
  const byParentId: BlockHandle[] = [];
  const byArray: BlockHandle[] = [];
  for (const childId of childIds) {
    const child = editor.getBlock(childId);
    if (!child) {
      continue;
    }
    if (
      child.props.parentId === handle.id &&
      editor.documentState.indexOf(childId) >= 0
    ) {
      byParentId.push(child);
    } else {
      byArray.push(child);
    }
  }
  return [...byParentId, ...byArray];
}

function serializeBlock(editor: Editor, handle: BlockHandle): PenBlockJSON {
  const block: PenBlockJSON = {
    id: handle.id,
    type: handle.type,
    props: { ...handle.props },
  };

  const inline = serializeInlineContent(handle.inlineDeltas());
  if (inline) {
    block.content = inline;
  }

  if (handle.type === "table") {
    const children = serializeTableChildren(handle);
    if (children.length > 0) {
      block.children = children;
    }
    return block;
  }

  const children = childHandles(editor, handle);
  if (children.length > 0) {
    block.children = children.map((child) => serializeBlock(editor, child));
  }

  return block;
}

function serializeTableChildren(handle: BlockHandle): PenBlockJSON[] {
  const table = handle.as("table");
  const rowCount = table?.tableRowCount() ?? 0;
  const colCount = table?.tableColumnCount() ?? 0;
  const rows: PenBlockJSON[] = [];

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const cells: PenBlockJSON[] = [];

    for (let colIndex = 0; colIndex < colCount; colIndex += 1) {
      const cell = table?.tableCell(rowIndex, colIndex);
      const inline = cell ? serializeInlineContent(cell.inlineDeltas()) : undefined;
      const cellJson: PenBlockJSON = {
        id: `cell-${rowIndex}-${colIndex}`,
        type: "__table_cell",
        props: {},
      };

      if (inline) {
        cellJson.content = inline;
      }

      cells.push(cellJson);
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

function serializeInlineContent(
  deltas: InlineDelta[],
): PenInlineContentJSON | undefined {
  const visibleDeltas = deltas.filter(
    (delta) =>
      typeof delta.insert !== "string" ||
      delta.insert !== "",
  );
  const textDeltas: Array<{ insert: string; attributes?: Record<string, unknown> }> =
    visibleDeltas.flatMap((delta) =>
      typeof delta.insert === "string"
        ? [{
            insert: delta.insert,
            ...(delta.attributes ? { attributes: delta.attributes } : {}),
          }]
        : [],
    );
  const text = textDeltas.map((delta) => delta.insert).join("");
  const marks = serializeMarks(textDeltas);
  const segments = serializeSegments(visibleDeltas);

  if (text.length === 0 && marks.length === 0 && segments.length === 0) {
    return undefined;
  }

  return {
    text,
    ...(marks.length > 0 ? { marks } : {}),
    ...(segments.length > 0 ? { segments } : {}),
  };
}

function serializeSegments(deltas: InlineDelta[]): PenInlineSegmentJSON[] {
  const segments: PenInlineSegmentJSON[] = [];

  for (const delta of deltas) {
    if (typeof delta.insert === "string") {
      if (delta.insert.length === 0) {
        continue;
      }
      segments.push({
        type: "text",
        text: delta.insert,
        ...(delta.attributes ? { attributes: delta.attributes } : {}),
      });
      continue;
    }

    segments.push({
      type: "node",
      nodeType: delta.insert.type,
      ...(Object.keys(delta.insert.props).length > 0
        ? { props: delta.insert.props }
        : {}),
    });
  }

  return segments;
}

function serializeMarks(
  deltas: Array<{ insert: string; attributes?: Record<string, unknown> }>,
): PenMarkJSON[] {
  const marks: PenMarkJSON[] = [];
  let offset = 0;

  for (const delta of deltas) {
    const length = delta.insert.length;
    const deltaOffset = offset;
    offset += length;

    if (length === 0 || !delta.attributes) {
      continue;
    }

    for (const [type, value] of Object.entries(delta.attributes)) {
      if (value == null || value === false) {
        continue;
      }

      marks.push({
        type,
        start: deltaOffset,
        end: deltaOffset + length,
        ...(isRecord(value) ? { props: value } : {}),
      });
    }
  }

  return marks;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
