import { expect, test } from "@playwright/test";
import { scenario } from "../../src/scenario";
import { clickOffset } from "../specHelpers";
import { readBackend, readDocumentText } from "./keys";

for (const backend of ["contenteditable", "EditContext"]) {
	const forceEditable = backend === "contenteditable";
	const initScript = forceEditable
		? () => {
				delete (window as { EditContext?: unknown }).EditContext;
			}
		: undefined;

	for (const route of ["binding", "command"]) {
		scenario(
			`K1 K3: highest ${route} owns select-all, bold and history once (${backend})`,
			async (s, page) => {
				test.skip(
					!forceEditable && test.info().project.name !== "chromium",
				);
				await s.load("hello-world");
				await clickOffset(page, "hello-p1", 0);
				expect((await readBackend(page)).hasEditContext).toBe(
					!forceEditable,
				);
				await page.keyboard.press("Shift+ArrowRight");
				const mod = process.platform === "darwin" ? "Meta" : "Control";
				for (const key of ["a", "b", "z", "y"]) {
					await page.keyboard.press(`${mod}+${key}`);
				}
				expect(await readDocumentText(page)).toBe("Hello worldabzy");
				await s.assert.selectionEquals({
					anchor: { blockId: "hello-p1", offset: 0 },
					focus: { blockId: "hello-p1", offset: 1 },
				});
			},
			{ url: `/?shortcut=${route}`, initScript },
		);
	}

	scenario(
		`D7: a collapsed bold shortcut marks the next typed character (${backend})`,
		async (s, page) => {
			test.skip(
				!forceEditable && test.info().project.name !== "chromium",
			);
			await s.load("hello-world");
			await page.keyboard.press("End");
			expect((await readBackend(page)).hasEditContext).toBe(
				!forceEditable,
			);
			const mod = process.platform === "darwin" ? "Meta" : "Control";
			await page.keyboard.press(`${mod}+b`);
			await page.keyboard.type("x");
			const snap = await page.evaluate(() =>
				window.__penConformance.documentSnapshot(),
			);
			expect(snap.blocks[0]?.deltas.at(-1)).toMatchObject({
				insert: "x",
				attributes: { bold: true },
			});
			await s.assert.domMatchesAuthority();
		},
		{ initScript },
	);
}
