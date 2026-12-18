// Vorschau, Kunde and Protokoll tabs: every view is audited for layout problems in both languages,
// both themes and two window sizes; controls keep their size when the language changes, and every
// interaction is checked for an actual effect.
import { expect, test, type Page } from "@playwright/test";
import { LANGS, audit, expectClean, germanSuspects, languageSizeChanges, start, type Lang, type Theme } from "./helpers";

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

/**
 * Popovers (Point & Speak, presence menu) float over the page by design, so whatever lies under
 * them counts as "covered" in the audit. Only "covered by <element of the overlay>" is ignored.
 */
async function expectCleanWithOverlay(page: Page, lang: Lang, errors: string[], overlay: string) {
  const parts = await page.locator(overlay).evaluate((root) => {
    const desc = (el: Element) => {
      const cls = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      return `<${el.tagName.toLowerCase()}${cls}>`;
    };
    return [root, ...root.querySelectorAll("*")].map(desc);
  });
  const coveredByOverlay = (p: string) => p.startsWith("control covered:") && parts.some((d) => p.endsWith(` under ${d}`));
  const problems = (await audit(page, lang)).filter((p) => !coveredByOverlay(p));
  expect([...problems, ...errors], "layout/console problems").toEqual([]);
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

      test(`preview frontend view (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, PREVIEW);
        await expect(page.locator(".browser--desktop")).toBeVisible();
        await expectClean(page, lang, errors);
        await shot(page, `frontend-${tag}`);
        await logGerman(page, lang, `frontend ${tag}`);
        await expectStableSizes(page);

        // selecting a layer in the navigation updates the inspector and the canvas
        await page.locator(".pnav__item--layer", { hasText: tx(lang, "Datumsfeld", "Date field") }).click();
        await expect(page.locator(".insp__sel h3")).toHaveText(tx(lang, "Datumsfeld", "Date field"));
        await expect(page.locator('.pick[data-area="date"]')).toHaveClass(/pick--selected/);

        // selecting on the canvas works too
        await page.locator('.pick[data-area="header"]').click();
        await expect(page.locator(".insp__sel h3")).toHaveText(tx(lang, "Überschrift", "Heading"));

        // navigation collapses and expands
        await page.getByTitle(tx(lang, "Navigation einklappen", "Collapse navigation")).click();
        await expect(page.locator(".pnav--rail")).toBeVisible();
        await expectClean(page, lang, errors);
        await page.getByTitle(tx(lang, "Navigation ausklappen", "Expand navigation")).first().click();
        await expect(page.locator(".pnav__item--layer").first()).toBeVisible();

        // mobile device
        await page.locator(".pv-bar .seg button", { hasText: tx(lang, "Mobil", "Mobile") }).click();
        await expect(page.locator(".browser--mobile")).toBeVisible();
        await expectClean(page, lang, errors);
        await shot(page, `mobile-${tag}`);
        await page.locator(".pv-bar .seg button", { hasText: "Desktop" }).click();
        await expect(page.locator(".browser--desktop")).toBeVisible();

        // the booking widget itself keeps working (customer site, German in both modes)
        const out = page.locator(".stepper output");
        await expect(out).toHaveText("2 Personen");
        await page.getByRole("button", { name: "Mehr" }).click();
        await expect(out).toHaveText("3 Personen");
      });

      test(`preview inspector tabs and comment (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, PREVIEW);
        const tab = (de: string, en: string) => page.getByRole("tab", { name: tx(lang, de, en) });

        // Abnahme: tests, diff, approve, request fix
        await tab("Abnahme", "Review").click();
        await expect(page.locator(".review")).toBeVisible();
        await expect(page.locator(".tests li").first()).toBeVisible();
        await expectClean(page, lang, errors);
        await shot(page, `review-${tag}`);
        await expectStableSizes(page);
        await page.locator(".review .seg button", { hasText: "Diff" }).click();
        await expect(page.locator(".diff")).toBeVisible();
        await expectClean(page, lang, errors);
        await page.getByRole("button", { name: tx(lang, "Freigeben", "Approve") }).click();
        await expect(page.locator(".review__ok")).toContainText("Demo Nutzer");
        await page.getByRole("button", { name: tx(lang, "Korrektur anfordern", "Request fix") }).click();
        await page.getByPlaceholder(tx(lang, "Was muss korrigiert werden?", "What needs fixing?")).fill("Abstand zu groß");
        await page.getByRole("button", { name: tx(lang, "Korrektur senden", "Send fix request") }).click();
        await expect(page.locator(".review__fix")).toBeVisible();
        await expectClean(page, lang, errors);

        // Aktivität shows the approval we just logged
        await tab("Aktivität", "Activity").click();
        await expect(page.locator(".feed li").first()).toContainText(tx(lang, "Korrektur angefordert", "requested a fix"));
        await expectClean(page, lang, errors);
        await shot(page, `activity-${tag}`);
        await logGerman(page, lang, `activity ${tag}`);

        // Auswahl: comment (needs the live room) and AI wish
        await tab("Auswahl", "Selection").click();
        const comment = page.locator(".insp__input").first();
        await expect(comment).toBeVisible();
        if (await comment.isEnabled()) {
          await comment.fill("Bitte größer");
          await page.getByRole("button", { name: tx(lang, "Kommentieren", "Post"), exact: true }).click();
          await expect(page.locator(".insp__comments li").last()).toContainText("Bitte größer");
        } else {
          console.log(`[${tag}] live room offline, comment not sent`);
        }
        await page.locator(".insp__ai textarea").fill("Stepper breiter");
        await page.getByRole("button", { name: tx(lang, "An AI senden", "Send to AI") }).click();
        await expect(page.locator(".insp__done")).toContainText(/BIS-\d+/);
        await expectClean(page, lang, errors);
        await shot(page, `selection-${tag}`);
        await expectStableSizes(page);
        await logGerman(page, lang, `selection ${tag}`);
      });

      test(`preview point & speak and presence (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, PREVIEW);

        await page.locator(".pv-dock__btn", { hasText: "Point & Speak" }).click();
        await expect(page.locator(".pv-banner")).toBeVisible();
        await page.locator('.pick[data-area="name"]').click();
        const pop = page.locator(".ps-pop");
        await expect(pop).toBeVisible();
        await expect(pop).toContainText(tx(lang, "Namensfeld", "Name field"));
        // the popover stays clear of the tool dock
        const popBox = (await pop.boundingBox())!;
        const dockBox = (await page.locator(".pv-dock").boundingBox())!;
        expect(popBox.y + popBox.height).toBeLessThan(dockBox.y);
        await expectCleanWithOverlay(page, lang, errors, ".ps-pop");
        await shot(page, `point-${tag}`);
        await logGerman(page, lang, `point ${tag}`);
        await pop.locator(".chip").first().click();
        await expect(pop.locator("textarea")).toHaveValue(tx(lang, "Text ändern", "Change text"));
        await pop.getByRole("button", { name: tx(lang, "Als Ticket anlegen", "Create ticket") }).click();
        await expect(pop).toBeHidden();
        await expect(page.locator(".pv-banner--ok")).toContainText(/BIS-\d+/);

        // back to select mode
        await page.locator(".pv-dock__btn", { hasText: tx(lang, "Auswählen", "Select") }).click();
        await expect(page.locator(".pv-point")).toHaveCount(0);

        // presence menu
        await page.locator(".pmenu__btn").click();
        await expect(page.locator(".pmenu__pop")).toBeVisible();
        await expect(page.locator(".pmenu__pop h4")).toHaveText(tx(lang, "Wer arbeitet woran", "Who is working on what"));
        // the whole team is listed: you, the demo colleague (simulated, online) with what she is doing
        const team = page.locator(".pmenu__team li");
        await expect(team.first()).toContainText("Demo Nutzer");
        const lena = page.locator('.pmenu__team li[data-member="Lena Berger"]');
        await expect(lena).toBeVisible();
        await expect(lena.locator(".pmenu__person--on")).toBeVisible();
        await expect(lena.locator(".pmenu__text .small")).not.toBeEmpty();
        await expect(page.locator(".pmenu__btn .pmenu__person")).toHaveCount(await page.locator(".pmenu__team .pmenu__person--on").count());
        await expectCleanWithOverlay(page, lang, errors, ".pmenu__pop");
        await shot(page, `presence-${tag}`);
        await logGerman(page, lang, `presence ${tag}`);
        await page.keyboard.press("Escape");
        await expect(page.locator(".pmenu__pop")).toBeHidden();
        // (popovers close on the language toggle click, so only the closed button is compared)
        await expectStableSizes(page, ".pmenu__btn");
      });

      test(`preview backend flow (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, PREVIEW);
        await page.locator(".pv-bar .seg button", { hasText: "Backend" }).click();
        await expect(page.locator(".flow")).toBeVisible();
        await expectClean(page, lang, errors);
        await shot(page, `backend-${tag}`);
        await logGerman(page, lang, `backend ${tag}`);
        await expectStableSizes(page);

        // the whole flow fits into the viewport at first
        const viewport = page.locator(".flow-viewport");
        const vp = (await viewport.boundingBox())!;
        const fitted = (await page.locator(".flow").boundingBox())!;
        expect(fitted.x).toBeGreaterThanOrEqual(vp.x - 1);
        expect(fitted.x + fitted.width).toBeLessThanOrEqual(vp.x + vp.width + 1);
        const level = page.locator(".flow-zoom__level");
        const start = await level.textContent();

        // + / − buttons zoom
        await page.getByRole("button", { name: tx(lang, "Vergrößern", "Zoom in") }).click();
        expect((await page.locator(".flow").boundingBox())!.width).toBeGreaterThan(fitted.width * 1.2);
        await expect(level).not.toHaveText(start!);
        await page.getByRole("button", { name: tx(lang, "Verkleinern", "Zoom out") }).click();
        await expect(level).toHaveText(start!);

        // Ctrl + wheel zooms at the pointer
        await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
        await page.keyboard.down("Control");
        await page.mouse.wheel(0, -200);
        await page.keyboard.up("Control");
        await expect.poll(async () => (await page.locator(".flow").boundingBox())!.width).toBeGreaterThan(fitted.width * 1.5);

        // dragging the background pans
        const before = (await page.locator(".flow").boundingBox())!;
        await page.mouse.move(vp.x + 12, vp.y + vp.height - 12);
        await page.mouse.down();
        await page.mouse.move(vp.x + 112, vp.y + vp.height - 52, { steps: 5 });
        await page.mouse.up();
        const after = (await page.locator(".flow").boundingBox())!;
        expect(after.x - before.x).toBeCloseTo(100, -1);
        expect(after.y - before.y).toBeCloseTo(-40, -1);

        // fit brings everything back
        await page.locator(".flow-zoom__fit").click();
        await expect(level).toHaveText(start!);
        await expectClean(page, lang, errors);

        await page.locator('.flow-node[data-area="direct"]').click();
        await expect(page.locator(".flow-node--selected")).toHaveAttribute("data-area", "direct");
        await expect(page.locator(".insp__sel h3")).toHaveText(tx(lang, "Direkt buchen", "Book directly"));
        await expect(page.locator(".insp__dl")).toBeVisible();
        await expectClean(page, lang, errors);
        await shot(page, `backend-node-${tag}`);
      });

      test(`customer tab (${tag})`, async ({ page }) => {
        const errors = await open(page, lang, "/p/bistro-wien/customer");
        await expect(page.locator(".customer__msg").first()).toBeVisible();
        await expectClean(page, lang, errors);
        await shot(page, `customer-${tag}`);
        await logGerman(page, lang, `customer ${tag}`);
        await expectStableSizes(page);

        // the earlier reply shows who checked and sent it
        await expect(page.locator('.customer__by[data-sent-by="Lena Berger"]')).toBeVisible();

        // approve and send the seeded draft
        const msg = page.locator(".customer__msg").first();
        const send = msg.getByRole("button", { name: tx(lang, "Senden", "Send") });
        await expect(send).toBeDisabled();
        await msg.locator(".customer__check input").check();
        await expect(send).toBeEnabled();
        await send.click();
        await expect(msg.locator(".badge--ok")).toContainText(tx(lang, "Gesendet", "Sent"), { useInnerText: true });
        await expect(msg.locator('.customer__by[data-sent-by="Demo Nutzer"]')).toBeVisible();
        await expectClean(page, lang, errors);

        // new message: PM agent checks it and drafts a reply
        await page.getByPlaceholder(tx(lang, "z. B. Frau Huber", "e.g. Ms Huber")).fill("Herr Maier");
        await page.locator(".customer__form textarea").fill("Können wir auch einen Gutschein anbieten?");
        await page.getByRole("button", { name: tx(lang, "Erfassen und PM-Agent prüfen lassen", "Add and let the PM agent check it") }).click();
        const fresh = page.locator(".customer__msg", { hasText: "Herr Maier" });
        await expect(fresh.locator(".customer__thinking")).toBeVisible();
        await expect(fresh.locator(".customer__impact")).toBeVisible({ timeout: 5000 });
        await expect(fresh.locator(".customer__draft")).toHaveValue(new RegExp(tx(lang, "Guten Tag Herr Maier", "Hello Herr Maier")));
        await expectClean(page, lang, errors);
        await shot(page, `customer-draft-${tag}`);
        await logGerman(page, lang, `customer draft ${tag}`);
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

// Switching the language at runtime re-renders the preview without a reload.
test("language toggle switches the preview live", async ({ page }) => {
  const errors = await openTab(page, "de", PREVIEW);
  await expect(page.getByRole("tab", { name: "Abnahme" })).toBeVisible();
  await page.locator(".lang-toggle button", { hasText: "EN" }).click();
  await expect(page.getByRole("tab", { name: "Review" })).toBeVisible();
  await expect(page.locator(".pnav__item--layer").first()).toHaveText(/Heading/);
  await expect(page.locator(".pv-bar")).toContainText("Share");
  await page.locator(".lang-toggle button", { hasText: "DE" }).click();
  await expect(page.getByRole("tab", { name: "Abnahme" })).toBeVisible();
  expect(errors).toEqual([]);
});
