// Core screens (login, projects, profile, wizard, workspace tab bar) in German and English at two viewport sizes.
import { expect, test, type Page } from "@playwright/test";
import { LANGS, THEMES, audit, expectClean, germanSuspects, languageSizeChanges, start, type Lang, type Theme } from "./helpers";

// every theme at 1440, light also at 1280
const RUNS: { size: { width: number; height: number }; theme: Theme }[] = [
  ...THEMES.map((theme) => ({ size: { width: 1440, height: 900 }, theme })),
  { size: { width: 1280, height: 800 }, theme: "light" },
];

let theme: Theme = "light";
const shot = (page: Page, name: string, lang: Lang, w: number) => page.screenshot({ path: `e2e/.shots/core-${name}-${lang}-${theme}-${w}.png` });

/**
 * Same check inside an open dialog: the overlay covers the top bar, so the language toggle is clicked by a
 * dispatched event (a real click would land on the overlay and close the dialog).
 */
async function expectStableDialog(page: Page, selector: string) {
  const measure = () =>
    page.evaluate(
      (sel) =>
        [...document.querySelectorAll(sel)].map((el) => {
          const r = el.getBoundingClientRect();
          return `${(el.textContent ?? "").trim().slice(0, 24)} ${Math.round(r.width)}x${Math.round(r.height)}`;
        }),
      selector,
    );
  const changes: string[] = [];
  for (let i = 0; i < 2; i++) {
    const before = await measure();
    const current = await page.evaluate(() => document.documentElement.lang);
    await page.locator(".topbar .lang-toggle button", { hasText: current === "de" ? "EN" : "DE" }).dispatchEvent("click");
    await page.waitForTimeout(200);
    const after = await measure();
    before.forEach((b, j) => {
      const sizeB = b.split(" ").pop();
      const sizeA = after[j]?.split(" ").pop();
      if (sizeA !== sizeB) changes.push(`${b} -> ${after[j]}`);
    });
  }
  expect(changes, "dialog controls that change size with the language").toEqual([]);
}

/** Switch the language twice (there and back): no control may change its size. */
async function expectStableSizes(page: Page, selector?: string) {
  expect(await languageSizeChanges(page, selector), "controls that change size with the language").toEqual([]);
  expect(await languageSizeChanges(page, selector), "controls that change size with the language (back)").toEqual([]);
}

/**
 * start() from helpers.ts, made reliable: its hash-only page.goto lets the running app (still logged out in memory)
 * redirect to #/login before the reload, which then lands on #/projects. Re-open the route once logged in.
 */
async function open(page: Page, lang: Lang, route: string) {
  const errors = await start(page, lang, route, theme);
  await page.goto("/#" + route);
  await page.waitForLoadState("networkidle");
  return errors;
}

/**
 * The wizard footer is sticky: content scrolled beneath it is "covered" by design and reachable by scrolling, so
 * those reports are false positives. Everything else is checked by expectClean.
 */
async function expectCleanWizard(page: Page, lang: Lang, errors: string[]) {
  // Controls scrolled half out of the top of the .workspace scroll area are clipped there, so the audit's point check
  // lands on the top bar above them. Skip exactly those controls (matched by their text) while they are clipped.
  const clipped = await page.evaluate(() => {
    const top = document.querySelector(".workspace")!.getBoundingClientRect().top;
    return [...document.querySelectorAll(".workspace button")]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.bottom > 0 && r.top + r.height / 2 < top;
      })
      .map((b) => (b.textContent ?? "").trim().slice(0, 30));
  });
  const problems = (await audit(page, lang)).filter((p) => {
    if (/^control covered: .* under <footer\.np-footer>$/.test(p)) return false;
    const m = /^control covered: <button[^>]*> "(.*)" under /.exec(p);
    return !(m && clipped.includes(m[1]!));
  });
  expect([...problems, ...errors], "layout/console problems").toEqual([]);
}

/**
 * Audit an open modal dialog. Everything behind the overlay is covered on purpose, so the audit would report every
 * background control as "covered". Hide the background (visibility is inherited, the overlay opts back in) while
 * auditing; the background itself is audited without the dialog in the same test.
 */
async function expectCleanDialog(page: Page, lang: Lang, errors: string[]) {
  await page.addStyleTag({ content: "body { visibility: hidden } .overlay { visibility: visible }" });
  await expectClean(page, lang, errors);
  await page.evaluate(() => document.querySelectorAll("style").forEach((s) => s.textContent?.includes(".overlay { visibility: visible }") && s.remove()));
}

async function logGerman(page: Page, lang: Lang, where: string) {
  if (lang !== "en") return;
  const left = await germanSuspects(page);
  if (left.length) console.log(`[${where}] German-looking text in en:\n  ${left.join("\n  ")}`);
}

/** Wizard step 1 with a name, a connected connector, an uploaded file and a note. */
async function fillStep1(page: Page, lang: Lang) {
  const de = lang === "de";
  await page.getByPlaceholder(de ? "z. B. Bistro Wien Reservierung" : "e.g. Bistro Wien reservations").fill("Bistro Wien Reservierung");
  await page.getByPlaceholder(de ? "z. B. Bistro Wien GmbH" : "e.g. Bistro Wien Ltd.").fill("Bistro Wien GmbH");
  await page.locator(".np-connector__main").first().click();
  await expect(page.locator(".np-connector--on")).toHaveCount(1);
  await page.locator(".np-drop input[type=file]").setInputFiles({ name: "regeln.md", mimeType: "text/markdown", buffer: Buffer.from("# Buchungsregeln\nAb 13 Gästen Telefonnummer anzeigen.") });
  await page.locator(".np-notes textarea").fill("Logo oben links, Farben laut Kickoff.");
  await page.locator(".np-notes button").click();
  await expect(page.locator(".np-list__item")).toHaveCount(3);
}

for (const run of RUNS) {
  const size = run.size;
  test.describe(`${size.width}x${size.height} ${run.theme}`, () => {
    test.use({ viewport: size });
    test.beforeEach(() => {
      theme = run.theme;
    });

    for (const lang of LANGS) {
      test(`login (${lang})`, async ({ page }) => {
        const errors = await start(page, lang, "/projects", theme);
        await page.evaluate(() => {
          const s = JSON.parse(localStorage.getItem("ensemble:v1")!);
          s.user = null;
          localStorage.setItem("ensemble:v1", JSON.stringify(s));
        });
        await page.goto("/#/login");
        await page.reload();
        await expect(page.locator(".login__form")).toBeVisible();
        await expect(page.locator(".login .lang-toggle")).toBeVisible();
        await shot(page, "login", lang, size.width);
        await logGerman(page, lang, "login");
        await expectClean(page, lang, errors);
        await expectStableSizes(page);
        // sign in works
        await page.locator("input[type=email]").fill("anna.berger@firma.at");
        await page.locator("input[type=password]").fill("x");
        await page.locator(".login__form button[type=submit]").click();
        await expect(page.locator(".project-grid")).toBeVisible();
        await expect(page.locator(".topbar__me-name")).toHaveText("Anna Berger");
      });

      test(`projects and profile dialog (${lang})`, async ({ page }) => {
        const errors = await start(page, lang, "/projects", theme);
        await shot(page, "projects", lang, size.width);
        await logGerman(page, lang, "projects");
        await expectClean(page, lang, errors);
        await expectStableSizes(page);
        await page.locator(".topbar__me").click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await shot(page, "profile", lang, size.width);
        await expectCleanDialog(page, lang, errors);
        await expectStableDialog(page, ".overlay button, .overlay .badge");
        await page.locator(".ad__option").nth(2).click();
        await page.locator(".ad__actions .btn--primary").click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      });

      test(`wizard step 1 (${lang})`, async ({ page }) => {
        const errors = await open(page, lang, "/new");
        await expectCleanWizard(page, lang, errors);
        await expectStableSizes(page);
        await fillStep1(page, lang);
        await shot(page, "step1", lang, size.width);
        await logGerman(page, lang, "step1");
        await expectCleanWizard(page, lang, errors);
        await expectStableSizes(page);
        // scroll down to the Second Brain list and audit it too
        await page.locator(".np-list").scrollIntoViewIfNeeded();
        await shot(page, "step1-list", lang, size.width);
        await expectCleanWizard(page, lang, errors);
        // MCP settings dialog
        await page.locator(".np-connector__cfg").nth(1).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await shot(page, "mcp", lang, size.width);
        await expectCleanDialog(page, lang, errors);
        await expectStableDialog(page, ".overlay button, .overlay input, .mcp__status, .mcp__row");
        // API token: segmented control, token field, mocked connection test (missing token, then ok)
        await page.locator(".mcp__seg button").nth(1).click();
        await expect(page.locator(".mcp__seg button").nth(1)).toHaveAttribute("aria-checked", "true");
        await page.locator(".mcp__test").click();
        await expect(page.locator(".mcp__status--error")).toBeVisible();
        await page.locator("#mcp-token").fill("xoxb-123");
        await page.locator(".mcp__test").click();
        await expect(page.locator(".mcp__status--testing")).toBeVisible();
        await expect(page.locator(".mcp__status--ok")).toBeVisible();
        // switches
        const readOnly = page.getByRole("switch").first();
        await expect(readOnly).toHaveAttribute("aria-checked", "true");
        await readOnly.click();
        await expect(readOnly).toHaveAttribute("aria-checked", "false");
        await page.locator("#mcp-scope").fill("#bistro-wien");
        await shot(page, "mcp-token", lang, size.width);
        await logGerman(page, lang, "mcp");
        await expectCleanDialog(page, lang, errors);
        await expectStableDialog(page, ".overlay button, .overlay input, .mcp__status, .mcp__row");
        await page.locator(".mcp__actions .btn--primary").click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page.locator(".np-connector").nth(1)).toContainText("#bistro-wien");
      });

      test(`wizard step 2 and 3 (${lang})`, async ({ page }) => {
        const errors = await open(page, lang, "/new");
        await fillStep1(page, lang);
        await page.locator(".np-footer .btn--primary").click();
        await expect(page.locator(".np-roles")).toBeVisible();
        await shot(page, "step2", lang, size.width);
        await logGerman(page, lang, "step2");
        await expectCleanWizard(page, lang, errors);
        await expectStableSizes(page);
        // add a frontend agent, then open its avatar dialog
        await page.locator(".np-role").nth(1).locator(".np-counter button").last().click();
        await expect(page.locator(".ap")).toHaveCount(5);
        await page.locator(".np-crew").scrollIntoViewIfNeeded();
        await shot(page, "step2-crew", lang, size.width);
        await expectCleanWizard(page, lang, errors);
        await page.locator(".ap__choose").first().click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await shot(page, "agent-avatar", lang, size.width);
        await expectCleanDialog(page, lang, errors);
        await expectStableDialog(page, ".overlay button, .overlay .badge");
        await page.locator(".ad__actions .btn--ghost").click();

        // step 3: planning, then table
        await page.locator(".np-footer .btn--primary").click();
        await expect(page.locator(".np-planning")).toBeVisible();
        await expectCleanWizard(page, lang, errors);
        await expect(page.locator(".np-table tbody tr")).toHaveCount(7);
        await page.locator(".np-add input").fill(lang === "de" ? "Impressum-Seite ergänzen" : "Add legal notice page");
        await page.locator(".np-add button[type=submit]").click();
        await expect(page.locator(".np-table tbody tr")).toHaveCount(8);
        await expect(page.locator(".np-mine")).toHaveCount(1);
        await shot(page, "step3", lang, size.width);
        await logGerman(page, lang, "step3");
        await expectCleanWizard(page, lang, errors);
        await expectStableSizes(page, "button, .badge, th, .np-step");
        await page.locator(".np-add").scrollIntoViewIfNeeded();
        await shot(page, "step3-add", lang, size.width);
        await expectCleanWizard(page, lang, errors);

        // start the project: lands on the workspace board
        await page.locator(".np-footer .btn--ok").click();
        await expect(page.locator(".tabs")).toBeVisible();
      });

      test(`workspace tab bar (${lang})`, async ({ page }) => {
        const errors = await open(page, lang, "/p/bistro-wien/board");
        await expect(page.locator(".tab")).toHaveCount(5);
        await shot(page, "workspace", lang, size.width);
        await expectStableSizes(page, ".topbar button, .topbar a.tab, .lang-toggle, .theme-toggle");
        // Only the top bar and tab bar belong to this spec; the tab contents are audited by the feature areas' specs.
        const problems = await audit(page, lang);
        const mine = problems.filter((p) => /topbar|\.tab\b|tab__count|lang-toggle/.test(p));
        expect(mine).toEqual([]);
        await expect(page.locator(".tab").nth(4)).toContainText(lang === "de" ? "Protokoll" : "Log");
        expect(errors).toEqual([]);
        // every tab is clickable and becomes active
        for (let i = 0; i < 5; i++) {
          await page.locator(".tab").nth(i).click();
          await expect(page.locator(".tab").nth(i)).toHaveClass(/tab--active/);
        }
      });
    }
  });
}

test("MCP connectors are English in English mode", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = await open(page, "en", "/new");
  const cards = page.locator(".np-connector__main");
  const n = await cards.count();
  for (let i = 0; i < n; i++) await cards.nth(i).click();
  await expect(page.locator(".np-connector--on")).toHaveCount(n);
  await page.locator(".np-list").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e/.shots/core-connectors-en.png", fullPage: true });
  expect(await germanSuspects(page)).toEqual([]);
  // the settings dialog too
  await page.locator(".np-connector__cfg").first().click();
  expect(await germanSuspects(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("theme toggle switches light and dark", async ({ page }) => {
  const errors = await start(page, "de", "/projects", "light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.locator(".topbar .theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".topbar__logo img")).toHaveAttribute("src", /white/);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe("rgb(247, 247, 245)");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // toggles are aligned: same height, same vertical center
  const boxes = await page.evaluate(() => [".theme-toggle", ".lang-toggle"].map((s) => document.querySelector(".topbar " + s)!.getBoundingClientRect()).map((r) => [r.height, r.top + r.height / 2]));
  expect(boxes[0]).toEqual(boxes[1]);
  expect(errors).toEqual([]);
});

test("toggling DE/EN updates the text immediately", async ({ page }) => {
  const errors = await start(page, "de", "/projects");
  await expect(page.locator("h1")).toHaveText("Projekte");
  await page.locator(".lang-toggle button", { hasText: "EN" }).click();
  await expect(page.locator("h1")).toHaveText("Projects");
  await expect(page.locator(".topbar .btn--ghost")).toHaveText("Sign out", { useInnerText: true });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.goto("/#/new");
  await expect(page.locator(".np-step").first()).toContainText("Project & knowledge");
  await page.locator(".lang-toggle button", { hasText: "DE" }).click();
  await expect(page.locator(".np-step").first()).toContainText("Projekt & Wissen");
  await page.locator(".lang-toggle button", { hasText: "EN" }).click();

  await page.goto("/#/p/bistro-wien/board");
  await expect(page.locator(".tab").nth(1)).toContainText("Preview", { useInnerText: true });
  await page.locator(".lang-toggle button", { hasText: "DE" }).click();
  await expect(page.locator(".tab").nth(1)).toContainText("Vorschau", { useInnerText: true });
  expect(errors).toEqual([]);
});
