// Second Brain: graph, document, wiki/ontology, search, notes and MCP sources, in both languages and themes,
// zoom, language-stable sizes, and a project created through the wizard that gets the same Second Brain as the demo.
import { expect, test, type Page } from "@playwright/test";
import { LANGS, THEMES, audit, expectClean, expectCleanWithOverlay, germanSuspects, languageSizeChanges, start, type Lang, type Theme } from "./helpers";

const ROUTE = "/p/bistro-wien/brain";
const CONFIGS: { lang: Lang; theme: Theme; width: number; height: number }[] = [
  ...LANGS.flatMap((lang) => THEMES.map((theme) => ({ lang, theme, width: 1440, height: 900 }))),
  ...LANGS.map((lang) => ({ lang, theme: "light" as Theme, width: 1280, height: 800 })),
];
const L = (lang: Lang, de: string, en: string) => (lang === "de" ? de : en);
const TEXT = { useInnerText: true };

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `e2e/.shots/brain-${name}.png` });
}

/** start() sometimes ends on #/projects while other pages reload in parallel; make sure the Second Brain tab is open. */
async function open(page: Page, lang: Lang, theme: Theme = "light", route = ROUTE) {
  const errors = await start(page, lang, route, theme);
  for (let i = 0; i < 3 && !(await page.locator(".brain").isVisible()); i++) {
    await page.goto("/#" + route);
    await page.waitForLoadState("networkidle");
  }
  await expect(page.locator(".brain")).toBeVisible();
  return errors;
}

/**
 * expectClean for an open modal dialog: everything behind the overlay is covered on purpose, so the audit would report
 * every background control as "covered" (false positive). Hide the background while auditing (same approach as
 * core.spec.ts); the background itself is audited without the dialog in the same test.
 */
async function expectCleanModal(page: Page, lang: Lang, errors: string[]) {
  const style = await page.addStyleTag({ content: "body { visibility: hidden } .overlay { visibility: visible }" });
  const problems = await audit(page, lang);
  await style.evaluate((s) => s.remove());
  expect([...problems, ...errors], "layout/console problems").toEqual([]);
}

/** Wait until the graph layout no longer moves. */
async function settledGraph(page: Page) {
  await mode(page, "Graph").click();
  await expect(page.locator(".graph__object").first()).toBeVisible();
  let last = "";
  for (let i = 0; i < 20; i++) {
    const now = JSON.stringify(await page.locator(".graph__object").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON())));
    if (now === last) return;
    last = now;
    await page.waitForTimeout(150);
  }
}

async function logGerman(page: Page, lang: Lang, where: string) {
  if (lang === "en") console.log(`[brain ${where}] German-looking text:`, await germanSuspects(page));
}

const mode = (page: Page, de: string) => page.locator(".brain__modes button", { hasText: de }).first();
const level = (page: Page) => page.locator(".graph__level");

for (const { lang, theme, width, height } of CONFIGS)
  test.describe(`brain ${lang} ${theme} ${width}`, () => {
    test.use({ viewport: { width, height } });
    const tag = `${lang}-${theme}-${width}`;

    test("overview links rules to evidence and keeps unresolved questions separate", async ({ page }) => {
      const errors = await open(page, lang, theme);
      const overview = page.locator(".brief");
      await expect(overview.locator("tbody tr")).toHaveCount(3);
      await expect(overview).toContainText("Kinder mitgezählt");
      const openItems = overview.locator("section").last();
      await expect(openItems.locator("article")).toHaveCount(2);
      await expect(openItems).toContainText(/1[.,]800/);
      await expect(openItems.locator("button", {hasText:"Angebot v1"})).toBeVisible();
      await expectClean(page, lang, errors);
      await shot(page, `overview-${tag}`);
      expect(await languageSizeChanges(page)).toEqual([]);
      expect(await languageSizeChanges(page)).toEqual([]);
      await overview.locator(".brief__source", {hasText:"Kickoff-Meeting"}).first().click();
      await expect(page.locator(".brain__doc-view")).toContainText("Große Gruppen");
      await mode(page, "Überblick").click();
      await overview.locator("summary").first().click();
      await overview.locator("details button").first().click();
      await expect(overview.locator("details")).toHaveCount(0);
      await expect(overview.locator("strong", {hasText:"Ja, alle Gäste zählen"})).toBeVisible();
      await expectClean(page, lang, errors);
    });

    test("graph mode, clicking a node opens the note", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await settledGraph(page);
      await expectClean(page, lang, errors);
      await logGerman(page, lang, "graph");
      await shot(page, `graph-${tag}`);

      // object type filter menu
      await page.locator(".graph__filter summary").click();
      await expect(page.locator(".graph__menu")).toBeVisible();
      await expectCleanWithOverlay(page, lang, errors, ".graph__menu");
      await shot(page, `graph-filter-${tag}`);
      await page.locator(".graph__filter summary").click();

      await page.locator(".graph__object", { hasText: "Frau Huber" }).first().click();
      await expect(page.locator(".brain__doc-view h3")).toHaveText("Frau Huber", TEXT);
    });

    test("document mode: wikilinks and backlinks navigate", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await page.locator(".brain__doc-title").getByText("Online-Reservierung", { exact: true }).click();
      const title = page.locator(".brain__doc-view h3");
      await expect(title).toHaveText("Online-Reservierung", TEXT);
      await expect(page.locator(".backlinks h4")).toContainText(L(lang, "Verbindungen von", "Linked from"));
      await expectClean(page, lang, errors);
      await logGerman(page, lang, "document");
      await shot(page, `doc-${tag}`);

      await page.locator(".md a.wikilink", { hasText: "Buchungsregel" }).first().click();
      await expect(title).toHaveText("Buchungsregel", TEXT);
      await expectClean(page, lang, errors);
      await shot(page, `doc-rule-${tag}`);

      const back = page.locator(".backlinks button").first();
      const target = await back.locator(".backlinks__title").innerText();
      await back.click();
      await expect(title).toHaveText(target, TEXT);

      // edit and cancel
      await page.getByRole("button", { name: L(lang, "Bearbeiten", "Edit") }).click();
      await expect(page.locator(".brain__editor")).toBeVisible();
      await expectClean(page, lang, errors);
      await page.getByRole("button", { name: L(lang, "Abbrechen", "Cancel") }).click();
      await expect(page.locator(".brain__editor")).toHaveCount(0);
    });

    test("ontology / wiki mode", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await mode(page, "Wiki").click();
      await expect(page.locator(".onto")).toBeVisible();
      await expectClean(page, lang, errors);
      await logGerman(page, lang, "wiki");
      await shot(page, `wiki-${tag}`);
      await page.locator(".onto__type .onto__note").first().click();
      await expect(page.locator(".brain__doc-view")).toBeVisible();
    });

    test("search filters the list", async ({ page }) => {
      const errors = await open(page, lang, theme);
      const total = await page.locator(".brain__doc").count();
      await page.locator(".brain__search").fill("Huber");
      await expect.poll(() => page.locator(".brain__doc").count()).toBeLessThan(total);
      await expect(page.locator(".brain__doc-title").getByText("Frau Huber", { exact: true })).toBeVisible();
      await expectClean(page, lang, errors);
      await shot(page, `search-${tag}`);
      await page.getByRole("button", { name: L(lang, "Suche und Filter zurücksetzen", "Reset search and filter") }).click();
      await expect(page.locator(".brain__doc")).toHaveCount(total);

      // source filter dropdown
      await page.locator(".brain__filter").click();
      await expect(page.locator(".brain__list .brain__source").first()).toBeVisible();
      await expectClean(page, lang, errors);
      await shot(page, `sources-${tag}`);
    });

    test("adding a note", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await page.getByRole("button", { name: L(lang, "Notiz", "Note"), exact: true }).click();
      await expect(page.locator(".brain__panel")).toBeVisible();
      await expectClean(page, lang, errors);
      await logGerman(page, lang, "note form");
      await shot(page, `note-form-${tag}`);
      const panel = page.locator(".brain__panel");
      await panel.locator("input").fill("Testnotiz");
      await panel.locator("select").selectOption("meeting");
      await panel.locator("textarea").fill("# Testnotiz\n\nSiehe [[Buchungsregel]].");
      await panel.getByRole("button", { name: L(lang, "Notiz speichern", "Save note") }).click();
      await expect(page.locator(".brain__doc-view h3")).toHaveText("Testnotiz", TEXT);
      await expect(page.locator(".brain__doc-view .badge").first()).toHaveText("Meeting", TEXT);
      await expectClean(page, lang, errors);
      await shot(page, `note-saved-${tag}`);
    });

    test("MCP: settings, connecting spinner, connected source", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await page.getByRole("button", { name: "MCP", exact: true }).click();
      const row = page.locator(".brain__connector-row").first();
      await expect(row).toBeVisible();
      await expectClean(page, lang, errors);
      await logGerman(page, lang, "mcp");
      await shot(page, `mcp-${tag}`);

      await row.locator(".brain__cfg").click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expectCleanModal(page, lang, errors);
      await logGerman(page, lang, "mcp settings");
      await shot(page, `mcp-settings-${tag}`);
      await page.keyboard.press("Escape");
      if (await dialog.isVisible()) await page.locator(".overlay").click({ position: { x: 5, y: 5 } });
      await expect(dialog).toHaveCount(0);

      const name = await row.locator("strong").innerText();
      await row.locator(".brain__connector").click();
      await expect(row.locator(".spinner")).toBeVisible();
      await expect(row.locator(".brain__connector")).toHaveAttribute("aria-busy", "true");
      await shot(page, `mcp-connecting-${tag}`);
      await expect(page.locator(".brain__connector-row strong", { hasText: name })).toHaveCount(0);

      // the new source opens its document and shows up in the source filter
      await expect(page.locator(".brain__doc-view")).toBeVisible();
      await page.locator(".brain__filter").click();
      await expect(page.locator(".brain__list .brain__source-name", { hasText: name })).toBeVisible();
      await expectClean(page, lang, errors);
      await shot(page, `mcp-connected-${tag}`);
    });
  });

for (const theme of THEMES)
  test.describe(`brain ${theme}: language switch and zoom`, () => {
    test("switching the language keeps every control's size, in every mode", async ({ page }) => {
      await open(page, "de", theme);
      await settledGraph(page);
      expect(await languageSizeChanges(page), "graph EN").toEqual([]);
      expect(await languageSizeChanges(page), "graph DE").toEqual([]);
      await page.locator(".graph__filter summary").click();
      expect(await languageSizeChanges(page), "graph filter").toEqual([]);
      await page.locator(".graph__filter summary").click();

      await mode(page, "Dokument").click();
      await page.locator(".brain__doc-title").getByText("Buchungsregel", { exact: true }).click();
      expect(await languageSizeChanges(page), "document").toEqual([]);
      await mode(page, "Wiki").click();
      expect(await languageSizeChanges(page), "wiki").toEqual([]);
      await page.getByRole("button", { name: "MCP", exact: true }).click();
      expect(await languageSizeChanges(page), "mcp panel").toEqual([]);
    });

    test("graph zoom: buttons, Ctrl+wheel, wheel, pinch, pan, double-click fits", async ({ page }) => {
      const errors = await open(page, "de", theme);
      await settledGraph(page);
      const canvas = page.locator(".graph__canvas");
      const box = (await canvas.boundingBox())!;
      const svg = canvas.locator(":scope > svg");
      const pageScale = () => page.evaluate(() => window.visualViewport?.scale ?? 1);

      await expect(level(page)).toHaveText("100 %");
      await page.getByRole("button", { name: "Vergrößern" }).click();
      await expect(level(page)).toHaveText("125 %");
      await page.getByRole("button", { name: "Verkleinern" }).click();
      await expect(level(page)).toHaveText("100 %");

      // Ctrl + wheel zooms the graph to the cursor, not the page
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -200);
      await page.keyboard.up("Control");
      await expect.poll(async () => parseInt(await level(page).innerText())).toBeGreaterThan(150);
      expect(await pageScale()).toBe(1);
      // zoom to cursor: the point under the cursor stays, so the graph moved
      await expect(svg).toHaveAttribute("style", /translate\((?!0px, ?0px)/);
      await shot(page, `zoom-${theme}`);

      // double-click on the empty canvas fits the whole graph again
      // (dispatched on the canvas itself: after zooming, any point may be covered by an object)
      await canvas.dispatchEvent("dblclick");
      await expect(level(page)).toHaveText("100 %");

      // plain wheel zooms too
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 300);
      await expect.poll(async () => parseInt(await level(page).innerText())).toBeLessThan(100);
      await page.getByRole("button", { name: /Einpassen/ }).click();
      await expect(level(page)).toHaveText("100 %");

      // drag pans
      await page.mouse.move(box.x + 8, box.y + 8);
      await page.mouse.down();
      await page.mouse.move(box.x + 108, box.y + 58, { steps: 5 });
      await page.mouse.up();
      await expect(svg).toHaveAttribute("style", /translate\(100px, ?50px\)/);
      await canvas.dispatchEvent("dblclick");
      await expect(level(page)).toHaveText("100 %");

      // two-finger pinch (touch pointers) zooms
      await canvas.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const fire = (type: string, id: number, x: number) =>
          el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: cy, bubbles: true, isPrimary: id === 1 }));
        fire("pointerdown", 1, cx - 40);
        fire("pointerdown", 2, cx + 40);
        fire("pointermove", 1, cx - 80);
        fire("pointermove", 2, cx + 80);
        fire("pointerup", 1, cx - 80);
        fire("pointerup", 2, cx + 80);
      });
      await expect(level(page)).toHaveText("200 %");
      await expectClean(page, "de", errors);
    });
  });

// A project created through the wizard gets the same Second Brain as the curated demo:
// client, people, project, rules, requirements, decisions, offer, meeting and tickets, linked and navigable.
const NEW = {
  name: "Lotus Kursbuchung",
  client: "Yogastudio Lotus, Frau Berger",
  description:
    "Online-Kursbuchung für die Website des Studios. Ab 15 Anmeldungen wird eine Warteliste angezeigt. Die Buchung soll bis 31.01.2027 live sein. Budget 4.000 € netto.",
  note: "Kickoff-Call mit Herrn Novak am 12.01.2027\n\n- Wir haben entschieden, dass Zahlungen erst vor Ort erfolgen.\n- Kurse dürfen maximal 20 Plätze haben.\n- Frau Berger möchte Erinnerungen per E-Mail.",
};

async function createProject(page: Page, lang: Lang, theme: Theme) {
  const errors = await start(page, lang, "/new", theme);
  await expect(page.locator(".np")).toBeVisible();
  const fields = page.locator(".np-section").first();
  await fields.locator("input").nth(0).fill(NEW.name);
  await fields.locator("input").nth(1).fill(NEW.client);
  await fields.locator("textarea").fill(NEW.description);
  // Slack, Jira and Google Calendar samples (plain pages without curated types)
  const connectors = page.locator(".np-connector__main");
  for (const i of [1, 4, 5]) await connectors.nth(i).click();
  await expect(page.locator(".np-connector--on")).toHaveCount(3, { timeout: 10_000 });
  await page.locator(".np-notes textarea").fill(NEW.note);
  await page.locator(".np-notes button").click();
  await page.getByRole("button", { name: L(lang, "Weiter", "Next") }).click();
  await page.getByRole("button", { name: L(lang, "Weiter", "Next") }).click();
  const go = page.getByRole("button", { name: L(lang, "Projekt starten", "Start project") });
  await expect(go).toBeEnabled({ timeout: 10_000 });
  await go.click();
  await page.waitForURL(/#\/p\/[^/]+\/board/);
  await page.evaluate(() => { location.hash = location.hash.replace(/\/board$/, "/brain"); });
  await expect(page.locator(".brain")).toBeVisible();
  return errors;
}

for (const { lang, theme } of [{ lang: "de", theme: "light" }, { lang: "de", theme: "dark" }, { lang: "en", theme: "light" }] as const)
  test(`new project from the wizard gets a Second Brain like the demo (${lang} ${theme})`, async ({ page }) => {
    test.setTimeout(60_000);
    const errors = await createProject(page, lang, theme);
    const tag = `${lang}-${theme}`;

    // graph: typed entities and relations
    await settledGraph(page);
    expect(await page.locator(".graph__object").count()).toBeGreaterThanOrEqual(12);
    for (const title of ["Yogastudio Lotus", "Frau Berger", "Herr Novak", NEW.name, "Ab 15 Anmeldungen wird eine Warteliste angezeigt", "Budget 4.000 € netto"])
      await expect(page.locator(".graph__object strong", { hasText: title }).first(), title).toBeVisible();
    expect(await page.locator(".graph__predicate").count()).toBeGreaterThanOrEqual(10);
    await expectClean(page, lang, errors);
    await shot(page, `new-graph-${tag}`);
    expect(await languageSizeChanges(page), "graph").toEqual([]);
    await page.locator(".lang-toggle button", { hasText: lang.toUpperCase() }).first().click();

    // ontology / wiki index: the same types as the demo, plus tickets
    await mode(page, "Wiki").click();
    const types = (await page.locator(".onto__chip").allInnerTexts()).join("|");
    for (const type of lang === "de"
      ? ["Kunde", "Person", "Projekt", "Regel", "Anforderung", "Entscheidung", "Angebot", "Meeting", "Ticket"]
      : ["Customer", "Person", "Project", "Rule", "Requirement", "Decision", "Offer", "Meeting", "Ticket"])
      expect(types, type).toContain(type);
    await expectClean(page, lang, errors);
    await shot(page, `new-wiki-${tag}`);

    // document view: properties, relations and backlinks navigate like in the demo
    await page.locator(".onto__note", { hasText: "Frau Berger" }).first().click();
    const title = page.locator(".brain__doc-view h3");
    await expect(title).toHaveText("Frau Berger", TEXT);
    await expect(page.locator(".props")).toContainText(L(lang, "arbeitet bei", "works at"));
    await page.locator(".props a.wikilink", { hasText: "Yogastudio Lotus" }).click();
    await expect(title).toHaveText("Yogastudio Lotus", TEXT);
    await expect(page.locator(".brain__doc-view .badge").first()).toHaveText(L(lang, "Kunde", "Customer"), TEXT);
    await expect(page.locator(".backlinks")).toContainText("Frau Berger");
    await expectClean(page, lang, errors);
    await shot(page, `new-doc-${tag}`);
    await page.locator(".md a.wikilink", { hasText: NEW.name }).click();
    await expect(title).toHaveText(NEW.name, TEXT);
    await page.locator(".backlinks button", { hasText: "Ab 15 Anmeldungen" }).click();
    await expect(title).toContainText("Ab 15 Anmeldungen", TEXT);
    await expect(page.locator(".props")).toContainText(L(lang, "gilt für", "applies to"));

    // the meeting note from the wizard is a meeting with date and participants
    await page.locator(".brain__doc-title", { hasText: "Kickoff-Call" }).click();
    await expect(page.locator(".brain__doc-view .badge").first()).toHaveText("Meeting", TEXT);
    await expect(page.locator(".props")).toContainText("12.01.2027");
    await expect(page.locator(".props a.wikilink", { hasText: "Herr Novak" })).toBeVisible();
    await expectClean(page, lang, errors);
    await shot(page, `new-meeting-${tag}`);
  });
