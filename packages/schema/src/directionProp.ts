import {
	prop,
	resolveSchema,
} from "@input/pen-core";

/** optional writing direction; no default so unset stays unset (first-strong can run) */
export const directionProp = /* @__PURE__ */ resolveSchema(
  /* @__PURE__ */ prop
    .enum(["ltr", "rtl", "auto"])
    .optional()
    .default(undefined)
    .describe("Block writing direction"),
);
