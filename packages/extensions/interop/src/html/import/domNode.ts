/**
 * The parse-tree shape `domToBlocks` reads. Both parse backends produce it:
 * the browser's `DOMParser` (`./parse/browser`) and `htmlparser2`
 * (`./parse/node`), selected by the `#html-parse` subpath import.
 */
export interface DOMNode {
  type: string;
  tagName?: string;
  textContent?: string;
  attributes?: Record<string, string>;
  children?: DOMNode[];
}

/** Resolves stylesheet class rules onto one element; `undefined` leaves its style alone. */
export type StylesheetResolver = (
  tagName: string,
  classValue: string,
  inlineStyle: string,
) => string | undefined;

/** Builds a resolver from the text of every `<style>` element, or `null` when no admitted rule exists. */
export type StylesheetResolverFactory = (
  cssTexts: readonly string[],
) => StylesheetResolver | null;

/** Parses `html` in a detached `DOMParser` document: inert, no script runs and no subresource loads. */
export function parseHtmlWithDomParser(html: string): DOMNode {
  const doc = new globalThis.DOMParser().parseFromString(html, "text/html");
  return {
    type: "root",
    children: Array.from(doc.body.childNodes).map(domNodeToDOMNode),
  };
}

function domNodeToDOMNode(node: globalThis.Node): DOMNode {
  const result: DOMNode = {
    type:
      node.nodeType === 1
        ? "element"
        : node.nodeType === 3
          ? "text"
          : "other",
  };

  if (node.nodeType === 1) {
    const el = node as globalThis.Element;
    result.tagName = el.tagName.toLowerCase();
    result.attributes = {};
    for (const attr of el.attributes) {
      result.attributes[attr.name.toLowerCase()] = attr.value;
    }
  }

  if (node.nodeType === 3) {
    result.textContent = node.textContent ?? "";
  }

  if (node.childNodes.length > 0) {
    result.children = Array.from(node.childNodes).map(domNodeToDOMNode);
  }

  return result;
}

/** SEC3 stylesheet pre-pass on a detached `DOMParser` document. */
export function inlineStylesheetDeclarationsWithDomParser(
  html: string,
  createResolver: StylesheetResolverFactory,
): string {
  const document = new globalThis.DOMParser().parseFromString(
    html,
    "text/html",
  );
  const resolve = createResolver(
    [...document.querySelectorAll("style")].map(
      (element) => element.textContent ?? "",
    ),
  );
  if (resolve === null) {
    return html;
  }
  for (const element of document.body.querySelectorAll("[class]")) {
    const style = resolve(
      element.localName,
      element.getAttribute("class") ?? "",
      element.getAttribute("style") ?? "",
    );
    if (style !== undefined) {
      element.setAttribute("style", style);
    }
  }
  return document.body.innerHTML;
}
