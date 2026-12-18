import { mixedBlockId, mixedFixtureIdentity, mixedFixtureTargets } from "@input/pen-test";
import { expect } from "@playwright/test";
import { scenario } from "../src/scenario";

const { paragraph } = mixedFixtureTargets(1_000);
const target = `[data-block-id="${paragraph}"]`;
const vanilla = { url: "/?surface=vanilla" };

scenario(
	"SCALE7, S2: a distant vanilla block stays mounted, receives a remote edit and accepts typing on reveal",
	async (s, page) => {
		await s.load("scale-1k");
		const block = page.locator(target);
		await expect(page.locator("[data-pen-editor-block]")).toHaveCount(
			mixedFixtureIdentity(1_000).totalBlocks,
		);
		const chunks = page.locator("[data-pen-block-chunk]");
		const chunk = chunks.filter({ has: block });
		await expect(chunks.first()).toHaveCSS("content-visibility", "visible");
		await expect(chunks.last()).toHaveCSS("content-visibility", "visible");
		const supported = await page.evaluate(() =>
			CSS.supports("content-visibility", "auto") &&
			CSS.supports("contain-intrinsic-block-size", "auto 1lh") &&
			CSS.supports("overflow-clip-margin", "4px"),
		);
		await expect(chunk).toHaveCSS("content-visibility", supported ? "auto" : "visible");
		if (supported) {
			await expect(chunk).toHaveCSS("--pen-chunk-height", /^[1-9]\d*px$/);
		}
		const before = await block.textContent();
		await s.remote.apply([
			{ type: "splice-text", blockId: paragraph, from: 0, to: 0, insert: "peer " },
		]);
		expect(await block.textContent()).toBe(`peer ${before}`);
		if (supported) {
			// A geometry read here would itself lay out the distant block.
			expect(await block.evaluate((node) =>
				node.checkVisibility({ contentVisibilityAuto: true }),
			)).toBe(false);
		}

		await page.evaluate((id) => {
			window.__penConformance.selectCaretWithAffinity(id, 5, "downstream");
		}, paragraph);
		await expect(block).toBeInViewport();
		await expect(block).toBeFocused();
		await expect(chunk).toHaveCSS("content-visibility", "visible");
		await s.keyboard.type("local ");
		expect(await block.textContent()).toBe(`peer local ${before}`);
		expect(await page.evaluate((id) => window.__penConformance.blockText(id), paragraph))
			.toBe(`peer local ${before}`);
	},
	vanilla,
);

scenario(
	"SCALE7, S2: moving the caret in the same turn as mount reveals the requested paragraph",
	async (s, page) => {
		await page.evaluate((id) => {
			window.__penConformance.load("scale-1k");
			window.__penConformance.focusText(0);
			window.__penConformance.selectCaretWithAffinity(id, 0, "downstream");
			return window.__penConformance.whenIdle();
		}, paragraph);
		const block = page.locator(target);
		await expect(block).toBeFocused();
		await expect(block).toBeInViewport();
		await s.assert.domMatchesAuthority();
	},
	vanilla,
);

scenario(
	"SCALE7, S2: moving focus after a resize keeps the clicked paragraph under the pointer",
	async (s, page) => {
		await s.load("scale-1k");
		const previous = `[data-block-id="${mixedBlockId(201)}"]`;
		await page.locator(previous).click();
		await expect(page.locator(previous)).toBeFocused();
		// Make the earlier chunk taller while focused. On blur it must keep
		// its new height, even though it is now well outside the viewport.
		await page.addStyleTag({ content: `${previous} { min-height: 1800px }` });
		const block = page.locator(target);
		// Playwright may still scroll while finding a stable click point.
		// Measure at the press, before the editor transfers focus.
		const press = await block.evaluateHandle((node) => {
			const position = { top: Number.NaN };
			document.addEventListener("pointerdown", () => {
				position.top = node.getBoundingClientRect().top;
			}, { capture: true, once: true });
			return position;
		});
		await block.click();
		await expect(block).toBeFocused();
		const top = await press.evaluate((position) => position.top);
		expect(await block.evaluate((node) => node.getBoundingClientRect().top)).toBeCloseTo(top, 0);
		await s.assert.domMatchesAuthority();
	},
	vanilla,
);

scenario(
	"SCALE7: replacing the document with a long list and paragraphs estimates space per block",
	async (s, page) => {
		const ids = await page.evaluate(() => {
			window.__penConformance.load("scale-1k");
			// Include the toggle children, which the fixture links by parentId.
			return window.__penConformance.preorderBlockIds;
		});
		const host = page.locator("[data-pen-editor-blocks-host]");
		await page.addStyleTag({ content: `
			[data-pen-editor-block] { height: 100px }
			[data-pen-block-chunk]:last-child > [data-pen-editor-block]:last-child { height: 25000px }
		` });
		await s.apply([
			...ids.map((blockId) => ({ type: "delete-block" as const, blockId })).reverse(),
			...ids.map((id, index) => ({
				type: "insert-block" as const,
				blockId: `new-${id}`,
				blockType: index < ids.length / 2 ? "bulletListItem" : "paragraph",
				props: {},
				position: "last" as const,
			})),
		]);
		await expect(page.locator("[data-pen-editor-block]")).toHaveCount(ids.length);
		// Neither a single group with hundreds of items nor an oversized
		// final paragraph should inflate the space reserved for ordinary rows.
		const height = () => host.evaluate((node) => node.getBoundingClientRect().height);
		const estimated = await height();
		await page.addStyleTag({ content: "[data-pen-block-chunk] { content-visibility: visible }" });
		const natural = await height();
		expect(Math.abs(estimated - natural)).toBeLessThan(natural * 0.01);
	},
	vanilla,
);

scenario(
	"SCALE7, HOST6: print and a host override lay out the whole document",
	async (s, page) => {
		await s.load("scale-1k");
		const chunk = page.locator("[data-pen-block-chunk]").filter({ has: page.locator(target) });
		await page.emulateMedia({ media: "print" });
		await expect(chunk).toHaveCSS("content-visibility", "visible");
		await page.emulateMedia({ media: "screen" });
		await page.addStyleTag({ content: "[data-pen-block-chunk] { content-visibility: visible }" });
		await expect(chunk).toHaveCSS("content-visibility", "visible");
		await s.load("scale-1k");
		await expect(chunk).toHaveCSS("--pen-chunk-height", "");
	},
	vanilla,
);

scenario(
	"SCALE7, HOST6: another editor adopting chrome leaves unstyled chunks in normal layout",
	async (s, page) => {
		await s.load("scale-1k");
		const chunk = page.locator("[data-pen-block-chunk]").filter({ has: page.locator(target) });
		await expect(chunk).toHaveCSS("content-visibility", "visible");
		await expect(chunk).toHaveCSS("--pen-chunk-height", "");
		await page.evaluate(() => {
			window.__penConformance.mountSecondEditor("Styled editor");
		});
		await expect(chunk).toHaveCSS("content-visibility", "visible");
	},
	{ url: "/?surface=vanilla&unstyled=1" },
);
