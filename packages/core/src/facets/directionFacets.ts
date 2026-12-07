import type { BlockHandle, Editor } from "@input/pen-types";

import type { BlockDirection } from "../direction/firstStrong";
import { defineFacet } from "./defineFacet";

export type BlockDirectionResolver = (
	block: BlockHandle,
	editor: Editor,
) => BlockDirection | null | undefined;

export const blockDirectionFacet = /* @__PURE__ */ defineFacet<
	BlockDirectionResolver,
	readonly BlockDirectionResolver[]
>({
	name: "pen.blockDirection",
	combine: (inputs) => inputs,
});

export const defaultDirectionFacet = /* @__PURE__ */ defineFacet<
	BlockDirection,
	BlockDirection
>({
	name: "pen.defaultDirection",
	combine: (inputs) => inputs[0] ?? "ltr",
});
