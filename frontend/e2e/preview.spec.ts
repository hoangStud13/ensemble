// Vorschau and Protokoll tabs: every view is audited for layout problems in both languages,
// both themes and two window sizes; controls keep their size when the language changes, and every
// interaction is checked for an actual effect.
import { expect, test, type Page } from "@playwright/test";
import { LANGS, expectCleanWithOverlay, expectClean, germanSuspects, languageSizeChanges, start, type Lang, type Theme } from "./helpers";

const CONFIGS: { width: number; height: number; theme: Theme }[] = [
  { width: 1440, height: 900, theme: "light" },
  { width: 1440, height: 900, theme: "dark" },
  { width: 1280, height: 800, theme: "light" },
];

const PREVIEW = "/p/bistro-wien/preview";

/**
 * start() sometimes lands on /projects (the app redirects while it boots), so make sure the
 * wanted tab is open before testing it.
 */
async function openTab(page: Page, lang: Lang, route: string, theme: Theme = "light") {
  const errors = await start(page, lang, route, theme);
  if (!page.url().endsWith("#" + route)) await page.evaluate((r) => (location.hash = r), route);
  await expect(page.locator(`.tab--active[href="#${route}"]`)).toBeVisible();
  return errors;
}

/** Switching DE <-> EN (and back) must not resize any control on the current screen. */
async function expectStableSizes(page: Page, selector?: string) {
  expect(await languageSizeChanges(page, selector), "sizes after language switch").toEqual([]);
  expect(await languageSizeChanges(page, selector), "sizes after switching back").toEqual([]);
}

/** Picks the German or English text. */
const tx = (lang: Lang, de: string, en: string) => (lang === "de" ? de : en);

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `e2e/.shots/preview-${name}.png` });
}

/** English mode: print visible text that still looks German (customer data stays German on purpose). */
async function logGerman(page: Page, lang: Lang, where: string) {
  if (lang !== "en") return;
  const s = await germanSuspects(page);
  if (s.length) console.log(`[german suspects: ${where}]\n  ` + s.join("\n  "));
}

for (const lang of LANGS)
  for (const { theme, ...size } of CONFIGS) {
    const tag = `${lang}-${size.width}-${theme}`;
    const open = (page: Page, l: Lang, route: string) => openTab(page, l, route, theme);

    test.describe(`${lang} ${size.width}x${size.height} ${theme}`, () => {
      test.use({ viewport: size });

      for (const view of ["frontend", "backend"]) test(`preview ${view} (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, PREVIEW);
        if (view === "backend") {
          await page.locator(".ws-switch button").last().click();
          await expect(page.locator(".ws-node")).toHaveCount(7);
          await expect(page.locator(".ws-team")).toContainText("Demo Nutzer");
        } else {
          await expect(page.locator(".ws-frame")).toBeVisible();
          await page.locator(".ws-play").click();
          await expect(page.locator(".ws-pin")).toHaveCount(0);
          await page.locator(".ws-play").click();
          await page.locator(".ws-nav .ws-nav__toggle").click();
          await expect(page.locator(".ws-nav--rail")).toBeVisible();
          await page.locator(".ws-nav .ws-nav__toggle").click();
        }
        await expectClean(page, lang, errors);
        await shot(page, `${view}-${tag}`);
        await logGerman(page, lang, view);
        await expectStableSizes(page);
        await page.locator(".ws-pmenu__btn").click();
        await expect(page.locator(".ws-pmenu__pop")).toContainText("Lena Berger");
        await expectCleanWithOverlay(page, lang, errors, ".ws-pmenu__pop");
        await page.locator(".ws-pmenu__btn").click();

        const scale = page.locator(".ws-zoomer__value");
        const fitted = await scale.innerText();
        await page.locator(".ws-zoomer button").nth(2).click();
        await expect(scale).not.toHaveText(fitted);
        await scale.click();
        await expect(scale).toHaveText("100%");
        await page.locator(".ws-stage").hover();
        await page.keyboard.down("Control");
        await page.mouse.wheel(0, -100);
        await page.keyboard.up("Control");
        await expect(scale).not.toHaveText("100%");
        await page.locator(".ws-zoomer button").last().click();
        await expect(scale).toHaveText(fitted);
        await page.locator(".ws-side .ws-nav__toggle").click();
        await page.locator(".ws-pin").click();
        await expect(page.locator("#ws-comment-input")).toBeFocused();
        await page.locator(".ws-ai-btn").click();
        await expect(page.locator("#ws-ai-input")).toBeFocused();
        await page.locator("#ws-ai-input").fill("Test");
        await page.locator("#ws-ai-input").press("Enter");
        await expect(page.locator(".ws-msg--ai")).toHaveCount(2);
        await expectClean(page, lang, errors);
      });

      test(`log tab (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, "/p/bistro-wien/log");
        const entries = page.locator(".log__entry");
        await expect(entries.first()).toBeVisible();
        const all = await entries.count();
        await expectClean(page, lang, errors);
        await shot(page, `log-${tag}`);
        await logGerman(page, lang, `log ${tag}`);
        await expectStableSizes(page);

        // filter by person: only Lena's entries, then everyone again
        const lena = page.locator('.log__chip[data-person="Lena Berger"]');
        await lena.click();
        await expect(lena).toHaveAttribute("aria-pressed", "true");
        const mine = await entries.count();
        expect(mine).toBeGreaterThan(0);
        expect(mine).toBeLessThan(all);
        for (const who of await entries.locator(".log__body strong").allTextContents()) expect(who).toBe("Lena Berger");
        await expectClean(page, lang, errors);
        await shot(page, `log-person-${tag}`);
        await lena.click();
        await expect(entries).toHaveCount(all);

        // each filter shows only its kind; "Alle" restores everything
        for (const kind of ["freigabe", "antwort", "zuweisung", "agent", "kunde"]) {
          const chip = page.locator(".log__chips").first().locator(".log__chip").nth(["freigabe", "antwort", "zuweisung", "agent", "kunde"].indexOf(kind) + 1);
          await chip.click();
          await expect(chip).toHaveClass(/log__chip--active/);
          const n = await entries.count();
          expect(await page.locator(`.log__entry--${kind}`).count()).toBe(n);
          if (n === 0) await expect(page.locator(".log__empty")).toBeVisible();
          await expectClean(page, lang, errors);
        }
        await page.locator(".log__chips").first().locator(".log__chip").first().click();
        await expect(entries).toHaveCount(all);

        // export downloads a Markdown file
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          page.getByRole("button", { name: tx(lang, "Als Markdown exportieren", "Export as Markdown") }).click(),
        ]);
        expect(download.suggestedFilename()).toBe(tx(lang, "protokoll-bistro-wien.md", "log-bistro-wien.md"));
      });
    });
  }

test("language toggle switches the preview live", async ({ page }) => {
  const errors = await openTab(page, "de", PREVIEW);
  await expect(page.locator(".ws-side__title")).toHaveText("Hero-Sektion");
  await page.locator(".lang-toggle button", { hasText: "EN" }).click();
  await expect(page.locator(".ws-side__title")).toHaveText("Hero section");
  await expect(page.locator(".ws-share")).toHaveAccessibleName("Share");
  await page.locator(".lang-toggle button", { hasText: "DE" }).click();
  await expect(page.locator(".ws-side__title")).toHaveText("Hero-Sektion");
  expect(errors).toEqual([]);
});
