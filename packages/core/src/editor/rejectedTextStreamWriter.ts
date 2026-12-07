import type { Point, TextStreamWriter } from "@input/pen-types";

/** A writer that drops every write; `openTextStream` returns it when a stream cannot open (ST1). */
export function createRejectedTextStreamWriter(point: Point): TextStreamWriter {
	return {
		get position() {
			return point;
		},
		append() {},
		splice() {},
		flush() {},
		close() {},
		abort() {},
	};
}
