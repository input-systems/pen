import { describe, expect, it } from "vitest";

import { createStylesheetResolver } from "../sanitizePolicy";

describe("SEC3 stylesheet pre-pass", () => {
	it("SEC3: a pasted stylesheet of whitespace and semicolons parses in linear time", () => {
		const size = 500_000;
		const css = `${" ".repeat(size)}${";".repeat(size)}`;
		const started = performance.now();
		expect(createStylesheetResolver([css])).toBeNull();
		// Quadratic scanning took ~18 s at this size; linear takes milliseconds.
		expect(performance.now() - started).toBeLessThan(1_000);
	});

	it("SEC3: at-rule statements are still skipped and the class rule after them applies", () => {
		const resolve = createStylesheetResolver([
			`@import url(x.css);  @charset "utf-8"; .red { color: red; }`,
		]);
		expect(resolve).not.toBeNull();
		expect(resolve!("span", "red", "")).toContain("color: red");
	});
});
