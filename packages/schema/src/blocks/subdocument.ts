import {
	defineBlock,
	prop,
} from "@input/pen-core";
import { escapeHtml } from "../escapeHtml";

export const subdocument = /* @__PURE__ */ defineBlock("subdocument", {
  props: {
    title: /* @__PURE__ */ prop.string().default("Subdocument").describe("Nested document title"),
    subdocumentGuid: /* @__PURE__ */ prop
      .string()
      .optional()
      .describe("Stable Yjs guid for the nested subdocument"),
  },
  content: "subdocument",
  fieldEditor: "none",
  authoring: {
    flowCapability: "flow-delegated",
    selectionRole: "delegated",
  },
  display: {
    title: "Subdocument",
    description: "Nested Pen editor backed by a Yjs subdocument",
    group: "advanced",
    aliases: ["subdoc", "nested document"],
    hidden: true,
  },
  serialize: {
    toMarkdown: (block) =>
      `<!-- pen-subdocument:${escapeHtml(String(block.props.subdocumentGuid ?? ""))} -->`,
    toHTML: (block) =>
      `<div data-pen-subdocument="${escapeHtml(String(block.props.subdocumentGuid ?? ""))}"></div>`,
  },
});
