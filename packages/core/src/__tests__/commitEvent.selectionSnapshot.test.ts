import type { SelectionRecord } from "@input/pen-types";
import { describe, expect, it } from "vitest";

import { snapshotSelectionRecord } from "../editor/commitEvent";

describe("commit event selection snapshots", () => {
	it("OB6: a cell selection record keeps its in-cell text range and is a copy", () => {
		const record: SelectionRecord = {
			state: {
				type: "cell",
				blockId: "t",
				anchor: { row: 0, col: 1 },
				head: { row: 0, col: 1 },
				text: { anchor: 2, focus: 5 },
			},
			version: 4,
			origin: "pointer",
			commitId: 3,
		};

		const snapshot = snapshotSelectionRecord(record);

		expect(snapshot).toEqual(record);
		expect(snapshot.state).not.toBe(record.state);
		const state = snapshot.state as { anchor: object; text: object };
		const source = record.state as { anchor: object; text: object };
		expect(state.anchor).not.toBe(source.anchor);
		expect(state.text).not.toBe(source.text);
	});
});
