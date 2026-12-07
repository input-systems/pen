// `#html-parse` for browser builds (package.json `imports`, `browser`
// condition): the browser's own HTML parser. A browser bundle of the HTML
// clipboard therefore ships no htmlparser2, entities, or domhandler code.
import {
  inlineStylesheetDeclarationsWithDomParser,
  parseHtmlWithDomParser,
  type DOMNode,
  type StylesheetResolverFactory,
} from "../domNode";

export function parseHTML(html: string): DOMNode {
  return parseHtmlWithDomParser(html);
}

export function inlineStylesheetDeclarations(
  html: string,
  createResolver: StylesheetResolverFactory,
): string {
  return inlineStylesheetDeclarationsWithDomParser(html, createResolver);
}
