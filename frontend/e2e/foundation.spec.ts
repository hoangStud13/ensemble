import { expect, test } from "@playwright/test";
import { THEMES, expectClean, languageSizeChanges, start } from "./helpers";

for (const theme of THEMES) {
  test(`top bar is clean and language-stable (${theme})`, async ({ page }) => {
    const errors = await start(page, "de", "/p/bistro-wien/board", theme);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    await expectClean(page, "de", errors);
    expect(await languageSizeChanges(page, ".topbar button, .topbar a.tab")).toEqual([]);
  });
}

