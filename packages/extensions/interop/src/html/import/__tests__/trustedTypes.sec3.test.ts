// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
	TRUSTED_TYPES_POLICY_NAME,
	parseInertHtmlDocument,
} from "../inertHtmlDocument";

// A page that enforces Trusted Types: `parseFromString` accepts only the
// policy's output. Installed before the module under test first parses.
const trusted = vi.hoisted(() => {
	const marked = new WeakSet<object>();
	const created: string[] = [];
	(globalThis as Record<string, unknown>).trustedTypes = {
		createPolicy(name: string, rules: { createHTML(input: string): string }) {
			created.push(name);
			return {
				createHTML(input: string) {
					const value = new String(rules.createHTML(input));
					marked.add(value);
					return value;
				},
			};
		},
	};
	return { marked, created };
});


describe("SEC3 browser parsing under Trusted Types", () => {
	it("SEC3: parses through one private pen-html policy, so an enforcing page can paste HTML", () => {
		const original = DOMParser.prototype.parseFromString;
		const inputs: unknown[] = [];
		DOMParser.prototype.parseFromString = function (input, type) {
			if (!trusted.marked.has(input as unknown as object)) {
				throw new TypeError("This document requires 'TrustedHTML' assignment.");
			}
			inputs.push(input);
			return original.call(this, String(input), type);
		};
		try {
			const first = parseInertHtmlDocument("<p>one</p>");
			const second = parseInertHtmlDocument("<p>two</p>");
			expect(first.body.textContent).toBe("one");
			expect(second.body.textContent).toBe("two");
			expect(trusted.created).toEqual([TRUSTED_TYPES_POLICY_NAME]);
			expect(inputs).toHaveLength(2);
		} finally {
			DOMParser.prototype.parseFromString = original;
		}
	});
});
