// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { inlineStylesheetDeclarationsWithDomParser } from "../domNode";
import { sanitizeHTML } from "../parse/browser";
import { createStylesheetResolver } from "../sanitizePolicy";

// SEC3 browser backend (`parse/browser.ts`), run on jsdom's DOMParser. jsdom
// does not implement a form's named properties, so these tests emulate DOM
// clobbering the way a browser exposes it: an accessor that shadows the DOM
// API on `HTMLFormElement` instances. Real-browser coverage of the same
// vectors is the conformance scenario `sec3-browser-sanitizer.spec.ts`.

const XSS = `<img src=x onerror="alert(1)"><a href="javascript:alert(1)">j</a><svg><script>alert(1)</script></svg>`;

const restores: Array<() => void> = [];

afterEach(() => {
  for (const restore of restores.splice(0).reverse()) {
    restore();
  }
});

function shadowFormProperty(name: string, read: (form: HTMLFormElement) => unknown): void {
  const prototype = HTMLFormElement.prototype;
  const previous = Object.getOwnPropertyDescriptor(prototype, name);
  Object.defineProperty(prototype, name, {
    configurable: true,
    get(this: HTMLFormElement) {
      return read(this);
    },
  });
  restores.push(() => {
    if (previous) {
      Object.defineProperty(prototype, name, previous);
    } else {
      delete (prototype as unknown as Record<string, unknown>)[name];
    }
  });
}

function realChildNodes(form: HTMLFormElement): NodeListOf<ChildNode> {
  return Object.getOwnPropertyDescriptor(Node.prototype, "childNodes")!.get!.call(
    form,
  ) as NodeListOf<ChildNode>;
}

function expectAllowlistOnly(output: string): void {
  expect(output).not.toMatch(/onerror|javascript:|<svg|<script|<form|<object/i);
}

describe("SEC3 browser sanitizer: DOM clobbering", () => {
  it("walks every child of a form whose childNodes is shadowed by a partial list", () => {
    // `<object name="childNodes">` twice: a RadioNodeList of just the two
    // objects until the walk unwraps them, then the real children.
    let reads = 0;
    shadowFormProperty("childNodes", (form) => {
      reads += 1;
      const real = Array.from(realChildNodes(form));
      return reads === 1 ? real.filter((node) => node.nodeName === "OBJECT") : real;
    });
    const output = sanitizeHTML(
      `<p>before</p><form><object name="childNodes"></object><object name="childNodes"></object>${XSS}</form><p>after</p>`,
    );
    expectAllowlistOnly(output);
    expect(output).toContain("<p>before</p>");
    expect(output).toContain("<p>after</p>");
  });

  it("does not throw when a form's localName, nodeType or remove are shadowed", () => {
    const shadow = document.createElement("input");
    for (const name of ["localName", "nodeType", "remove", "replaceWith", "namespaceURI"]) {
      shadowFormProperty(name, () => shadow);
    }
    let output = "";
    expect(() => {
      output = sanitizeHTML(`<p>a</p><form><input name="localName">${XSS}</form><p>b</p>`);
    }).not.toThrow();
    expectAllowlistOnly(output);
    expect(output).toContain("<p>a</p>");
    expect(output).toContain("<p>b</p>");
  });

  it("drops a clobbered form with its content, as DOMPurify does", () => {
    const shadow = document.createElement("input");
    shadowFormProperty("attributes", () => shadow);
    expect(sanitizeHTML(`<p>a</p><form><p>inside</p>${XSS}</form>`)).toBe("<p>a</p>");
  });

  it("keeps the admitted content of a form that is not clobbered", () => {
    expect(sanitizeHTML(`<form><p>inside</p><input type="checkbox" checked name="x"></form>`)).toBe(
      `<p>inside</p><input type="checkbox" checked="">`,
    );
  });

  it("applies stylesheet rules past a form that shadows getAttribute and setAttribute", () => {
    const shadow = document.createElement("input");
    shadowFormProperty("getAttribute", () => shadow);
    shadowFormProperty("setAttribute", () => shadow);
    const html = `<style>.c{font-weight:bold}</style><form class="c"><p>in</p></form><p class="c">styled</p>`;
    expect(() =>
      inlineStylesheetDeclarationsWithDomParser(html, createStylesheetResolver),
    ).not.toThrow();
    const output = sanitizeHTML(html);
    expect(output).toContain(`<p class="c" style="font-weight: bold">styled</p>`);
    expectAllowlistOnly(output);
  });
});

describe("SEC3 browser sanitizer: DOMPurify parity details", () => {
  it("neutralises the is attribute with an empty value", () => {
    expect(sanitizeHTML(`<b is="x-foo">bar</b>`)).toBe(`<b is="">bar</b>`);
  });

  it("drops URL schemes DOMPurify drops and keeps data: only on img", () => {
    const output = sanitizeHTML(
      `<a href="java&#x09;script:alert(1)">a</a><a href="data:text/html,x">b</a><img src="data:image/png;base64,AAAA"><a href="https://ok.test/">c</a>`,
    );
    expect(output).toBe(
      `<a>a</a><a>b</a><img src="data:image/png;base64,AAAA"><a href="https://ok.test/">c</a>`,
    );
  });

  it("removes raw-text and foreign-content containers with their content", () => {
    for (const html of [
      `<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>t`,
      `<template><img src=x onerror=alert(1)></template>t`,
      `<math><mi><style><img src=x onerror=alert(1)></style></mi></math>t`,
    ]) {
      const output = sanitizeHTML(html);
      expect(output).not.toMatch(/<img|<template|<math|<noscript|<style/);
      expect(output.replace(/<\/?p>/g, "")).toBe("t");
    }
  });
});
