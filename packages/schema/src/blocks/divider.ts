import { defineBlock } from "@input/pen-core";

export const divider = /* @__PURE__ */ defineBlock("divider", {
  content: "none",
  fieldEditor: "none",
  authoring: {
    flowCapability: "flow-structural",
    selectionRole: "structural",
  },
  display: {
    title: "Divider",
    description: "Visual separator",
    group: "basic",
    aliases: ["hr", "separator", "line"],
  },
  serialize: {
    toMarkdown: () => "---",
    toHTML: () => "<hr />",
  },
});
