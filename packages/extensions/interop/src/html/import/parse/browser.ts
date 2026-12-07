// `#html-parse` for browser builds (package.json `imports`, `browser`
// condition). The browser's own HTML parser does the work htmlparser2,
// entities, and DOMPurify do headless, so a browser bundle of the HTML
// clipboard ships none of them.
//
// SEC3 browser backend: the input is parsed into a detached `DOMParser`
// document, which is inert (no script runs, no subresource loads, no event
// handler fires), and that tree is reduced to the same closed allowlist
// DOMPurify enforces headless (`SANITIZE_CONFIG`, `admitSanitizedAttribute`),
// mirroring DOMPurify's element, content, and URI rules for that allowlist.
import {
  applyStylesheetRules,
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
import { untrustedDom, type UntrustedDom } from "../untrustedDom";
import { parseInertHtmlDocument } from "../inertHtmlDocument";

export function parseHTML(html: string): DOMNode {
  return parseHtmlWithDomParser(html);
}

export function inlineStylesheetDeclarations(
  html: string,
  createResolver: StylesheetResolverFactory,
): string {
  return inlineStylesheetDeclarationsWithDomParser(html, createResolver);
}

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const ALLOWED_TAGS = new Set<string>(SANITIZE_CONFIG.ALLOWED_TAGS);
const ALLOWED_ATTRS = new Set<string>(SANITIZE_CONFIG.ALLOWED_ATTR);
const FORBIDDEN_TAGS = new Set<string>(SANITIZE_CONFIG.FORBID_TAGS);
const FORBIDDEN_ATTRS = new Set<string>(SANITIZE_CONFIG.FORBID_ATTR);
/** DOMPurify's default FORBID_CONTENTS: removed elements whose content goes with them. */
const FORBIDDEN_CONTENT_TAGS = new Set([
  "annotation-xml",
  "audio",
  "colgroup",
  "desc",
  "foreignobject",
  "head",
  "iframe",
  "math",
  "mi",
  "mn",
  "mo",
  "ms",
  "mtext",
  "noembed",
  "noframes",
  "noscript",
  "plaintext",
  "script",
  "selectedcontent",
  "style",
  "svg",
  "template",
  "thead",
  "title",
  "video",
  "xmp",
]);
/** DOMPurify's URI_SAFE_ATTRIBUTES within the allowlist: no URI check. */
const URI_SAFE_ATTRS = new Set(["alt", "class", "title", "style"]);
/** DOMPurify's DATA_URI_TAGS within the allowlist. */
const DATA_URI_TAGS = new Set(["img"]);
// DOMPurify's IS_ALLOWED_URI and ATTR_WHITESPACE.
const ALLOWED_URI =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i;
const ATTR_WHITESPACE =
  // eslint-disable-next-line no-control-regex -- C0 controls are the point: DOMPurify strips them before the URI test.
  /[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g;
const ARIA_ATTR = /^aria-[\w-]+$/;
// DOMPurify's ATTR_VALUE_BREAKOUT (SAFE_FOR_XML).
const MARKUP_IN_ATTR =
  /((--!?|])>)|<\/(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)/i;
const LEADING_WHITESPACE = /^[\r\n\t ]+/;

function isAdmittedAttributeValue(
  tagName: string,
  name: string,
  value: string,
): boolean {
  if (ARIA_ATTR.test(name)) {
    return true;
  }
  if (!ALLOWED_ATTRS.has(name) || FORBIDDEN_ATTRS.has(name)) {
    return false;
  }
  if (URI_SAFE_ATTRS.has(name)) {
    return true;
  }
  if (ALLOWED_URI.test(value.replace(ATTR_WHITESPACE, ""))) {
    return true;
  }
  if (
    (name === "src" || name === "href") &&
    value.startsWith("data:") &&
    DATA_URI_TAGS.has(tagName)
  ) {
    return true;
  }
  return value === "";
}

function sanitizeAttributes(dom: UntrustedDom, element: Element): void {
  const tagName = dom.localName(element);
  for (const attribute of Array.from(dom.attributes(element))) {
    const name = attribute.name.toLowerCase();
    const raw = name === "value" ? attribute.value : attribute.value.trim();
    dom.removeAttribute(element, attribute.name);
    if (name === "is") {
      // DOMPurify's neutralisation: the serializer re-emits a removed `is`
      // from the element's is value, and an empty attribute shadows it.
      dom.setAttribute(element, name, "");
      continue;
    }
    const admitted = admitSanitizedAttribute(name, raw);
    if (
      admitted === null ||
      MARKUP_IN_ATTR.test(admitted) ||
      !isAdmittedAttributeValue(tagName, name, admitted)
    ) {
      continue;
    }
    dom.setAttribute(element, name, admitted);
  }
}

// Every node is read and moved through `dom` (prototype accessors), never
// through its own properties: a clobbered `<form>` could otherwise hide
// children from this walk and have them moved out unsanitized.
function sanitizeChildren(dom: UntrustedDom, parent: Node): void {
  for (const child of dom.childNodes(parent)) {
    const nodeType = dom.nodeType(child);
    if (nodeType === 3) {
      continue;
    }
    if (nodeType !== 1) {
      dom.removeChild(parent, child);
      continue;
    }
    const element = child as Element;
    const tagName = dom.localName(element).toLowerCase();
    if (tagName === "form" && dom.isClobberedForm(element)) {
      // DOMPurify drops a clobbered form with its content.
      dom.removeChild(parent, element);
      continue;
    }
    if (
      dom.namespaceURI(element) !== HTML_NAMESPACE ||
      !ALLOWED_TAGS.has(tagName) ||
      FORBIDDEN_TAGS.has(tagName)
    ) {
      if (!FORBIDDEN_CONTENT_TAGS.has(tagName)) {
        // KEEP_CONTENT: the element goes, its admitted content stays in place.
        sanitizeChildren(dom, element);
        for (const grandchild of dom.childNodes(element)) {
          dom.insertBefore(parent, grandchild, element);
        }
      }
      dom.removeChild(parent, element);
      continue;
    }
    sanitizeAttributes(dom, element);
    sanitizeChildren(dom, element);
  }
}

/** SEC3 browser backend: the stylesheet pre-pass and the allowlist walk on one inert document. */
export function sanitizeHTML(html: string): string {
  const document = parseInertHtmlDocument(html);
  const dom = untrustedDom();
  if (/<style(?:\s|>)/i.test(html)) {
    applyStylesheetRules(document, createStylesheetResolver);
  }
  const body = dom.body(document);
  sanitizeChildren(dom, body);
  const leading = LEADING_WHITESPACE.exec(html)?.[0] ?? "";
  return leading + body.innerHTML;
}
