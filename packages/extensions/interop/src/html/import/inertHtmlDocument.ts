/**
 * SEC3: the Trusted Types policy name hosts list in their CSP
 * (`trusted-types pen-html`) to paste and import HTML on a page that enforces
 * `require-trusted-types-for 'script'`, as they listed `dompurify` for the
 * DOMPurify backend.
 */
export const TRUSTED_TYPES_POLICY_NAME = "pen-html";

type HtmlPolicy = { createHTML(input: string): unknown };
type TrustedTypesFactory = {
	createPolicy(
		name: string,
		rules: { createHTML(input: string): string },
	): HtmlPolicy;
};

let policy: HtmlPolicy | null | undefined;

/**
 * The input `parseFromString` accepts on this page. The policy is private to
 * this module and its output only ever enters a detached `DOMParser`
 * document, which runs no script and loads nothing before the allowlist walk.
 */
function parserInput(html: string): string {
	if (policy === undefined) {
		const factory = (globalThis as { trustedTypes?: TrustedTypesFactory })
			.trustedTypes;
		try {
			policy = factory
				? factory.createPolicy(TRUSTED_TYPES_POLICY_NAME, {
						createHTML: (input) => input,
					})
				: null;
		} catch {
			// The page's CSP does not allow the name; parsing a string then
			// throws only where Trusted Types are enforced, as before.
			policy = null;
		}
	}
	return policy ? (policy.createHTML(html) as string) : html;
}

/** Parses `html` into a detached, inert `DOMParser` document. */
export function parseInertHtmlDocument(html: string): Document {
	return new globalThis.DOMParser().parseFromString(
		parserInput(html),
		"text/html",
	);
}
