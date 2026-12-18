import { mixedFixtureTargets } from "@input/pen-test";
import { expect, test } from "@playwright/test";
import { scenario } from "../src/scenario";

// The default DevTools tree prunes skipped text. The screen reader tree
// must expose it even before the user scrolls to the paragraph.
test.use({ launchOptions: { args: ["--force-renderer-accessibility=screen-reader"] } });
test.skip(({ browserName }) => browserName !== "chromium", "Requires Chromium's accessibility protocol");

scenario(
	"SCALE7, AX1: a distant paragraph is in the screen reader tree on open",
	async (s, page) => {
		await s.load("scale-1k");
		const { paragraph } = mixedFixtureTargets(1_000);
		const expected = await page.evaluate((id) => window.__penConformance.blockText(id), paragraph);
		const session = await page.context().newCDPSession(page);
		const { nodes } = await session.send("Accessibility.getFullAXTree");
		expect(nodes.some((node) =>
			!node.ignored && node.role?.value === "StaticText" && node.name?.value === expected,
		)).toBe(true);
	},
	{ url: "/?surface=vanilla" },
);
