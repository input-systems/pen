import {
	defineBlock,
	prop,
} from "@input/pen-core";
import { directionProp } from "../directionProp";
import {
  textAlignmentProp,
  textAlignmentStyle,
} from "../textAlignmentProp";

export const checkListItem = /* @__PURE__ */ defineBlock("checkListItem", {
  props: {
    indent: /* @__PURE__ */ prop.number().default(0).min(0).describe("Nesting depth"),
    parentId: /* @__PURE__ */ prop.string().optional().describe("Container parent block"),
    checked: /* @__PURE__ */ prop
      .boolean()
      .default(false)
      .describe("Whether the item is checked"),
    direction: directionProp,
    textAlignment: textAlignmentProp,
  },
  content: "inline",
  fieldEditor: "richtext",
  isContainer: true,
  placeholder: "To-do",
  display: {
    title: "Check List",
    description: "To-do list item with checkbox",
    group: "lists",
    aliases: ["todo", "checkbox", "task"],
  },
  serialize: {
    toMarkdown: (block) => {
      const indent = "  ".repeat((block.props.indent as number) ?? 0);
      const check = block.props.checked ? "x" : " ";
      return `${indent}- [${check}] ${block.content ?? ""}`;
    },
    toHTML: (block) => {
      const checked = block.props.checked ? " checked" : "";
      // SEC5: alignment and checked are closed values; content is serialized inline HTML.
      return `<li${textAlignmentStyle(block.props.textAlignment)}><input type="checkbox"${checked} disabled />${block.content ?? ""}</li>`;
    },
  },
});
