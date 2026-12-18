import { expect, test } from "@playwright/test";
import { LANGS, expectClean, germanSuspects, languageSizeChanges, start } from "./helpers";

const route = "/p/bistro-wien/customer";
for (const lang of LANGS) {
  for (const [width, height, theme] of [[1440, 900, "light"], [1440, 900, "dark"], [1280, 800, "light"]] as const) {
    const tag = `${lang}-${width}-${theme}`;
    test(`customer decisions, quotes and review (${tag})`, async ({ page }) => {
      await page.setViewportSize({width, height});
      const errors = await start(page, lang, route, theme);
      const clean = () => expectClean(page, lang, errors);
      const stable = async () => {
        expect(await languageSizeChanges(page)).toEqual([]);
        expect(await languageSizeChanges(page)).toEqual([]);
      };
      const customer = page.locator(".customer");
      await expect(customer.locator(".person", {hasText:"Demo Nutzer"})).toBeVisible();
      await clean();
      await stable();
      if (lang === "en") console.log("Customer data in German", await germanSuspects(page));
      await page.screenshot({path: `e2e/.shots/customer-${tag}.png`});
      await customer.locator(".addperson:visible").click();
      await customer.locator('[name="name"]').fill("Mia Müller");
      await customer.locator('[name="role"]').fill("Service");
      await customer.locator(".contactform .solid").click();
      await expect(customer.locator(".person", {hasText:"Mia Müller"})).toBeVisible();
      await clean();
      const timeline = customer.locator(".sectionactions button").last();
      await timeline.click();
      await expect(customer.locator(".moment").first()).toBeVisible();
      await stable();
      await clean();
      await timeline.click();
      await customer.locator(".item", {hasText:"Reservierung ohne Anzahlung"}).click();
      await expect(customer.locator(".byline")).toHaveCount(2);
      for (const byline of await customer.locator(".byline").all()) await expect(byline).toContainText("Lena Berger");
      await customer.locator(".back").click();
      await customer.locator(".reviewline").first().click();
      await expect(customer.locator(".comparison")).toContainText(/7[.,]200/);
      await customer.locator(".related button").first().click();
      await expect(customer.locator(".bill")).toContainText(/5[.,]400/);
      await clean();
      await customer.locator(".jump", {hasText:"Menü-Vorbestellung"}).click();
      await clean();
      await stable();
      const checks = customer.locator(".checklist input");
      const mark = customer.locator(".draft-actions .solid");
      await expect(mark).toBeDisabled();
      await checks.first().check();
      await expect(mark).toBeDisabled();
      await checks.last().check();
      await expect(mark).toBeEnabled();
      await checks.first().uncheck();
      await expect(mark).toBeDisabled();
      await checks.first().check();
      await mark.click();
      await expect(customer.locator(".byline")).toHaveCount(2);
      await expect(customer.locator(".byline").last()).toContainText("Demo Nutzer");
      await expect(mark).toHaveCount(0);
      const events = await page.evaluate(() => {
        const data = JSON.parse(localStorage.getItem("ensemble:v1")!);
        const project = data.projects.find((p: { id: string }) => p.id === "bistro-wien");
        return project.log.filter((e: { kind: string }) => e.kind === "kunde").slice(-4);
      });
      const reviewed = lang === "de" ? "hat Umfang und Kosten geprüft" : "checked scope and cost";
      expect(events.map((e: { text: string }) => e.text)).toEqual([
        expect.stringContaining(reviewed),
        expect.stringContaining(lang === "de" ? "Prüfung zurückgenommen" : "withdrew the review"),
        expect.stringContaining(reviewed),
        expect.stringContaining(lang === "de" ? "als gesendet markiert" : "as sent"),
      ]);
      for (const event of events) {
        expect(event.who).toBe("Demo Nutzer");
        expect(event.text).toContain("Anna Huber");
        expect(event.at).toBeGreaterThan(0);
      }
      await clean();
      await customer.locator(".back").click();
      await customer.locator(".sectionactions button").first().click();
      await customer.locator('[name="from"]').fill("Eva Klein");
      await customer.locator("textarea").fill("Gutscheine anbieten?");
      await customer.locator(".messageform .solid").click();
      const row = customer.locator(".item", {hasText:"Gutscheine anbieten?"});
      await expect(row.locator(".thinking")).toBeVisible();
      await expect(row.locator(".reviewline:not(.thinking)")).toBeVisible();
      await row.click();
      await expect(customer.locator(".comparison")).toContainText("Angebot v1");
      await expect(customer.locator(".draft")).toContainText(lang === "de" ? "Hallo Eva Klein" : "Hello Eva Klein");
      await expect(mark).toBeDisabled();
      await clean();
    });
  }
}
