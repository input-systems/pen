// SEC3: `sanitizeHTML` has one owner, this module; the backend is chosen by
// the `#html-parse` subpath import (DOMPurify headless, the browser's inert
// DOMParser document plus the same allowlist in browser builds).
export { sanitizeHTML } from "#html-parse";
export {
	ALLOWED_DATA_PEN_ATTRS,
	parseSafeStyleDeclarations,
} from "./sanitizePolicy";
