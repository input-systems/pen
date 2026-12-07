/**
 * SEC3: clobber-proof access to a tree parsed from untrusted HTML.
 *
 * A `<form>` exposes its named controls as properties that shadow the DOM API
 * (`<input name="childNodes">` makes `form.childNodes` that input, two of them
 * a `RadioNodeList`), so code walking an untrusted tree never reads a node's
 * own properties: every read and write calls the prototype's accessor or
 * method with the node as receiver, which named properties cannot reach.
 */
export interface UntrustedDom {
  childNodes(node: Node): ChildNode[];
  nodeType(node: Node): number;
  localName(element: Element): string;
  namespaceURI(element: Element): string | null;
  attributes(element: Element): NamedNodeMap;
  getAttribute(element: Element, name: string): string | null;
  setAttribute(element: Element, name: string, value: string): void;
  removeAttribute(element: Element, name: string): void;
  insertBefore(parent: Node, node: Node, reference: Node): void;
  removeChild(parent: Node, child: Node): void;
  /** `document.body`, read past any `<img name="body">` on the document. */
  body(document: Document): HTMLElement;
  querySelectorAll(root: Document | Element, selectors: string): Element[];
  /**
   * DOMPurify's `_isClobbered` probe set for a `<form>`, so both SEC3
   * backends drop the same forms whole.
   */
  isClobberedForm(element: Element): boolean;
}

let cached: UntrustedDom | undefined;

function getter<T>(prototype: object, name: string): (target: object) => T {
  const get = Object.getOwnPropertyDescriptor(prototype, name)?.get;
  if (!get) {
    throw new TypeError(`SEC3: no ${name} accessor`);
  }
  return (target) => get.call(target) as T;
}

/** Built on first use: browser-only globals are not touched at import time. */
export function untrustedDom(): UntrustedDom {
  if (cached) {
    return cached;
  }
  const node = globalThis.Node.prototype;
  const element = globalThis.Element.prototype;
  const childNodes = getter<NodeListOf<ChildNode>>(node, "childNodes");
  const nodeType = getter<number>(node, "nodeType");
  const attributes = getter<NamedNodeMap>(element, "attributes");
  const documentPrototype = globalThis.Document.prototype;
  const access: UntrustedDom = {
    childNodes: (target) => Array.from(childNodes(target)),
    nodeType,
    localName: getter<string>(element, "localName"),
    namespaceURI: getter<string | null>(element, "namespaceURI"),
    attributes,
    getAttribute: (target, name) => element.getAttribute.call(target, name),
    setAttribute: (target, name, value) =>
      element.setAttribute.call(target, name, value),
    removeAttribute: (target, name) =>
      element.removeAttribute.call(target, name),
    insertBefore: (parent, child, reference) => {
      node.insertBefore.call(parent, child, reference);
    },
    removeChild: (parent, child) => {
      node.removeChild.call(parent, child);
    },
    body: getter<HTMLElement>(documentPrototype, "body"),
    querySelectorAll: (root, selectors) =>
      Array.from(
        (nodeType(root) === 9 ? documentPrototype : element).querySelectorAll.call(
          root,
          selectors,
        ),
      ),
    isClobberedForm(target) {
      // Deliberate instance reads: each probe compares what the property
      // returns with what it has to be.
      const probe = target as unknown as Record<string, unknown>;
      return (
        typeof probe.nodeName !== "string" ||
        typeof probe.textContent !== "string" ||
        typeof probe.removeChild !== "function" ||
        probe.attributes !== attributes(target) ||
        typeof probe.removeAttribute !== "function" ||
        typeof probe.removeAttributeNode !== "function" ||
        typeof probe.getAttributeNode !== "function" ||
        typeof probe.setAttribute !== "function" ||
        typeof probe.namespaceURI !== "string" ||
        typeof probe.insertBefore !== "function" ||
        typeof probe.hasChildNodes !== "function" ||
        probe.nodeType !== nodeType(target) ||
        probe.childNodes !== childNodes(target)
      );
    },
  };
  cached = access;
  return access;
}
