import { expect } from "@playwright/test";
import { SEC3_WALK_HOSTILE_HTML, XSS_PROBE } from "../fixtures/hostile/vectors";
import { scenario } from "../src/scenario";

// SEC3: what `sanitizeHTML` returns must be safe to parse as HTML on its own,
// not only safe as input to Pen's converter. Every element and attribute is
// checked against the closed allowlist in a fresh inert document.
const ALLOWED_TAGS = [
	"p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "a",
	"strong", "b", "em", "i", "u", "s", "del", "strike", "code", "pre",
	"blockquote", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "img",
	"mark", "span", "div", "details", "summary", "input",
];
const ALLOWED_ATTRS = [
	"href", "src", "alt", "title", "width", "height", "class", "colspan",
	"rowspan", "type", "checked", "disabled", "style", "align", "start", "open",
];

for (const [index, html] of SEC3_WALK_HOSTILE_HTML.entries()) {
	scenario(
		`SEC3 sanitizeHTML: walk vector ${index} yields allowlist-only markup and inert blocks`,
		async (s, page) => {
			await s.load("hello-world");
			const result = await page.evaluate(
				({ source, tags, attrs }) => {
					let output: string;
					try {
						output = window.__penConformance.sanitizeHtml(source);
					} catch (error) {
						return { threw: String(error), violations: [] as string[] };
					}
					const doc = new DOMParser().parseFromString(output, "text/html");
					const violations: string[] = [];
					for (const element of doc.body.querySelectorAll("*")) {
						if (!tags.includes(element.localName)) {
							violations.push(`tag ${element.localName}`);
						}
						for (const attribute of element.attributes) {
							// DOMPurify's `is` neutralisation leaves an empty attribute.
							const neutralisedIs = attribute.name === "is" && attribute.value === "";
							if (
								!attrs.includes(attribute.name) &&
								!attribute.name.startsWith("aria-") &&
								!neutralisedIs
							) {
								violations.push(`attribute ${attribute.name}`);
							}
							if (/javascript:/i.test(attribute.value)) {
								violations.push(`url ${attribute.name}`);
							}
						}
					}
					return { threw: null, violations };
				},
				{ source: html, tags: ALLOWED_TAGS, attrs: ALLOWED_ATTRS },
			);
			expect(result.threw).toBeNull();
			expect(result.violations).toEqual([]);

			await s.importHtml(html);
			await s.assert.corpusSafe();
			const stored = await page.evaluate(() =>
				JSON.stringify(window.__penConformance.documentSnapshot()),
			);
			expect(stored).not.toContain("javascript:");
			expect(stored).not.toContain(XSS_PROBE);
		},
	);
}
