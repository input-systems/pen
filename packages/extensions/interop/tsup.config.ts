import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    html: "src/html.ts",
    markdown: "src/markdown.ts",
    json: "src/json.ts",
    xml: "src/xml.ts",
    // `#html-parse` (package.json `imports`): the browser condition gets the
    // DOMParser backend, everything else htmlparser2.
    "html-parse.browser": "src/html/import/parse/browser.ts",
    "html-parse.node": "src/html/import/parse/node.ts",
  },
  format: ["esm", "cjs"],
  dts: { compilerOptions: { stripInternal: true, ignoreDeprecations: "6.0" } },
  outDir: "dist",
  clean: true,
  external: [
    "#html-parse",
    "@input/pen-core",
    "@input/pen-ingest",
    "@input/pen-markdown",
    "@input/pen-types",
    "domhandler",
    "htmlparser2",
    "isomorphic-dompurify",
  ],
  outExtension({ format }) {
    return { js: format === "esm" ? ".mjs" : ".cjs" };
  },
});
