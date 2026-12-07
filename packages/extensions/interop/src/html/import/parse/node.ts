// `#html-parse` for headless builds (Node, workers, tests): htmlparser2.
// A browser host that resolves this module (bundled without the `browser`
// condition) and lacks `Object.hasOwn` keeps the HOST4 detached-DOMParser
// path.
import DOMPurify from "isomorphic-dompurify";
import { DomUtils, parseDocument } from "htmlparser2";
import type { ChildNode, Document, Element } from "domhandler";
import {
  inlineStylesheetDeclarationsWithDomParser,
  parseHtmlWithDomParser,
  type DOMNode,
  type StylesheetResolverFactory,
} from "../domNode";
import {
  admitSanitizedAttribute,
  createStylesheetResolver,
  SANITIZE_CONFIG,
} from "../sanitizePolicy";

function usesDomParser(): boolean {
  return (
    typeof Object.hasOwn !== "function" &&
    typeof globalThis.DOMParser !== "undefined"
  );
}

export function parseHTML(html: string): DOMNode {
  if (usesDomParser()) {
    return parseHtmlWithDomParser(html);
  }
  return htmlparser2ToDOMNode(parseDocument(html));
}

function htmlparser2ToDOMNode(node: Document | ChildNode): DOMNode {
  if (node.type === "text") {
    return {
      type: "text",
      textContent: "data" in node ? String(node.data) : "",
    };
  }

  if (node.type === "tag" || node.type === "script" || node.type === "style") {
    const el = node as Element;
    return {
      type: "element",
      tagName: el.name.toLowerCase(),
      attributes: el.attribs ?? {},
      children: el.children?.map(htmlparser2ToDOMNode),
    };
  }

  if ("children" in node && Array.isArray(node.children)) {
    return {
      type: "root",
      children: node.children.map(htmlparser2ToDOMNode),
    };
  }

  return { type: "other" };
}

function collectStyleTexts(node: Document | ChildNode, out: string[]): void {
  if (node.type === "style") {
    out.push(DomUtils.textContent(node));
  }
  if ("children" in node) {
    for (const child of node.children) {
      collectStyleTexts(child, out);
    }
  }
}

export function inlineStylesheetDeclarations(
  html: string,
  createResolver: StylesheetResolverFactory,
): string {
  if (usesDomParser()) {
    return inlineStylesheetDeclarationsWithDomParser(html, createResolver);
  }

  const document = parseDocument(html);
  const cssTexts: string[] = [];
  collectStyleTexts(document, cssTexts);
  const resolve = createResolver(cssTexts);
  if (resolve === null) {
    return html;
  }

  function visit(node: Document | ChildNode): void {
    if (node.type === "tag") {
      const element = node as Element;
      if (element.attribs.class) {
        const style = resolve!(
          element.name,
          element.attribs.class,
          element.attribs.style ?? "",
        );
        if (style !== undefined) {
          element.attribs.style = style;
        }
      }
    }
    if ("children" in node) {
      for (const child of node.children) {
        visit(child);
      }
    }
  }

  visit(document);
  return DomUtils.getOuterHTML(document);
}

type SanitizeAttributeHookEvent = {
  attrName: string;
  attrValue: string;
  keepAttr: boolean;
};

function uponSanitizeAttribute(
  _node: Node,
  data: SanitizeAttributeHookEvent,
): void {
  const admitted = admitSanitizedAttribute(data.attrName, data.attrValue);
  if (admitted === null) {
    data.keepAttr = false;
    data.attrValue = "";
    return;
  }
  data.attrValue = admitted;
}

/** SEC3 headless backend: the stylesheet pre-pass, then DOMPurify with the shared allowlist. */
export function sanitizeHTML(html: string): string {
  const withStylesheetRules = /<style(?:\s|>)/i.test(html)
    ? inlineStylesheetDeclarations(html, createStylesheetResolver)
    : html;
  DOMPurify.addHook("uponSanitizeAttribute", uponSanitizeAttribute);
  try {
    return DOMPurify.sanitize(withStylesheetRules, SANITIZE_CONFIG) as string;
  } finally {
    DOMPurify.removeHook("uponSanitizeAttribute");
  }
}
