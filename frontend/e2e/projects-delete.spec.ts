import { expect, test } from "@playwright/test";
import { LANGS, THEMES, audit, start } from "./helpers";

for (const lang of LANGS)
  for (const theme of THEMES) {
    test(`delete a project with confirmation (${lang}, ${theme})`, async ({ page }) => {
      const errors = await start(page, lang, "/projects", theme);
      const card = page.locator(".project-card-wrap").first();
      await card.hover();
      await card.locator(".project-card__delete").click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await page.screenshot({ path: `e2e/.shots/projects-delete-${lang}-${theme}.png` });
      // controls behind the modal are covered on purpose
      expect((await audit(page, lang)).filter((p) => !p.startsWith("control covered"))).toEqual([]);

      // cancel keeps the project
      await dialog.getByRole("button", { name: lang === "de" ? "Abbrechen" : "Cancel" }).click();
      await expect(page.locator(".project-card-wrap")).toHaveCount(1);

      // confirm removes it, also after reload
      await card.hover();
      await card.locator(".project-card__delete").click();
      await page.getByRole("alertdialog").getByRole("button", { name: lang === "de" ? "Löschen" : "Delete" }).click();
      await expect(page.locator(".project-card-wrap")).toHaveCount(0);
      await page.reload();
      await expect(page.locator(".project-card-wrap")).toHaveCount(0);

      // the demo comes back via "reset demo"
      await page.locator(".page-head .btn--ghost").click();
      await expect(page.locator(".project-card-wrap")).toHaveCount(1);
      expect(errors).toEqual([]);
    });
  }
