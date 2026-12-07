// SEC3: `sanitizeHTML` has one owner, this module; the backend is chosen by
// the `#html-parse` subpath import (DOMPurify headless, the browser's inert
// DOMParser document plus the same allowlist in browser builds).
import { sanitizeHTML as sanitizeWithBackend } from "#html-parse";

/**
 * Sanitizes untrusted HTML against the SEC3 allowlist and returns markup that
 * is safe to parse on its own. Headless builds run DOMPurify; builds that
 * resolve the `browser` condition walk an inert `DOMParser` document with the
 * same allowlist.
 *
 * Declared here rather than re-exported so the published types never name the
 * package-private `#html-parse` specifier, whose `types` entry is a source file
 * that is not published.
 */
export function sanitizeHTML(html: string): string {
	return sanitizeWithBackend(html);
}
export {
	ALLOWED_DATA_PEN_ATTRS,
	parseSafeStyleDeclarations,
} from "./sanitizePolicy";
