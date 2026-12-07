import {
	defineBlock,
	prop,
} from "@input/pen-core";
import { escapeHtml } from "../escapeHtml";

export const image = /* @__PURE__ */ defineBlock("image", {
  props: {
    src: /* @__PURE__ */ prop.string().default("").describe("Image URL or asset reference"),
    alt: /* @__PURE__ */ prop.string().optional().describe("Alt text for accessibility"),
    caption: /* @__PURE__ */ prop.string().optional().describe("Image caption"),
    width: /* @__PURE__ */ prop.number().optional().describe("Display width in pixels"),
  },
  content: "none",
  fieldEditor: "none",
  authoring: {
    flowCapability: "flow-structural",
    selectionRole: "structural",
  },
  display: {
    title: "Image",
    description: "Embedded image",
    group: "media",
    aliases: ["img", "picture", "photo"],
  },
  serialize: {
    toMarkdown: (block) => {
      const alt = block.props.alt ?? "";
      return `![${alt}](${block.props.src})`;
    },
    toHTML: (block) => {
      const alt = block.props.alt
        ? ` alt="${escapeHtml(String(block.props.alt))}"`
        : "";
      const width = block.props.width
        ? ` width="${escapeHtml(String(block.props.width))}"`
        : "";
      return `<img src="${escapeHtml(String(block.props.src ?? ""))}"${alt}${width} />`;
    },
  },
  a11y: {
    label: (props) => {
      const alt = typeof props.alt === "string" ? props.alt.trim() : "";
      if (alt.length > 0) {
        return alt;
      }
      const caption =
        typeof props.caption === "string" ? props.caption.trim() : "";
      if (caption.length > 0) {
        return caption;
      }
      return "Image";
    },
    roleDescription: "image",
  },
});
