// Board area: Kanban (team rail with agents and people, right rail with questions | communication tabs), ticket dialog,
// agent edit dialog, Orchestrator (diagram with zoom & pan, legend, task pool), answering a question, drag & drop.
// Every screen in both languages and both themes at 1440, plus light mode at 1280.
import { expect, test, type Page } from "@playwright/test";
import { LANGS, STABLE_SELECTOR, THEMES, audit, expectClean, germanSuspects, languageSizeChanges, start, type Lang, type Theme } from "./helpers";

const ROUTE = "/p/bistro-wien/board";
const CONFIGS: { lang: Lang; theme: Theme; width: number; height: number }[] = [
  ...LANGS.flatMap((lang) => THEMES.map((theme) => ({ lang, theme, width: 1440, height: 900 }))),
  ...LANGS.map((lang) => ({ lang, theme: "light" as Theme, width: 1280, height: 800 })),
];

/** Controls and fixed-layout labels whose size must not depend on the language. */
const SIZE_SELECTOR = `${STABLE_SELECTOR}, .orch__legend li, .column__head, .rail__tab, .agent-name__role, .ticket__role, .pool__group, .board__heading, .orch__zoom, .orch-team__head`;

/** expectClean, but ignoring controls under a modal overlay (the page behind a dialog is meant to be covered). */
async function clean(page: Page, lang: Lang, errors: string[], modal = false) {
  const problems = (await audit(page, lang)).filter((p) => !(modal && /^control covered: .* under <div\.overlay/.test(p)));
  expect([...problems, ...errors], "layout/console problems").toEqual([]);
}

/** Prints visible text that still looks German (English mode), for manual review. */
async function suspects(page: Page, lang: Lang, where: string) {
  if (lang !== "en") return;
  const s = await germanSuspects(page);
  if (s.length) console.log(`[${where}] german suspects:\n  ` + s.join("\n  "));
}

/** Drag a ticket onto a drop target with a real DataTransfer (HTML5 drag & drop events). */
async function drag(page: Page, source: string, target: string) {
  const dt = await page.evaluateHandle(() => new DataTransfer());
  await page.locator(source).first().dispatchEvent("dragstart", { dataTransfer: dt });
  await page.locator(target).first().dispatchEvent("dragenter", { dataTransfer: dt });
  await page.locator(target).first().dispatchEvent("dragover", { dataTransfer: dt });
  await page.locator(target).first().dispatchEvent("drop", { dataTransfer: dt });
}

/** start() from the helpers, then make sure the board is open (the login redirect sometimes wins the race). */
async function open(page: Page, lang: Lang, theme: Theme) {
  const errors = await start(page, lang, ROUTE, theme);
  if (!(await page.locator(".board").isVisible())) await page.goto("/#" + ROUTE);
  await expect(page.locator(".board .kanban, .board .orch").first()).toBeVisible();
  return errors;
}

/** Stops the live agent simulation (timers), so sizes can be compared before and after a language switch. */
async function freeze(page: Page) {
  await page.clock.install();
}

async function openOrchestrator(page: Page) {
  await page.locator(".board__toolbar .segmented button").nth(1).click();
  await page.locator(".orch__mode button").first().click(); // diagram
  await expect(page.locator(".orch-node").first()).toBeVisible();
}

const zoom = async (page: Page) => Number(await page.locator(".orch__inner").getAttribute("data-zoom"));
const translate = async (page: Page) =>
  page.locator(".orch__inner").evaluate((el) => {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return { x: m.e, y: m.f };
  });

/** A point in the diagram viewport that is empty canvas (no node, label or control). */
async function emptyPoint(page: Page) {
  return page.evaluate(() => {
    const vp = document.querySelector(".orch__viewport")!.getBoundingClientRect();
    for (let y = vp.top + 10; y < vp.bottom - 10; y += 20)
      for (let x = vp.left + 20; x < vp.right - 20; x += 20) {
        const el = document.elementFromPoint(x, y);
        if (el && el.closest(".orch__viewport") && !el.closest(".orch-node, .flight-label")) return { x, y };
      }
    return null;
  });
}

/** Pairs of boxes (by selector) that overlap each other. */
async function overlaps(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const els = [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility());
    const out: string[] = [];
    for (let i = 0; i < els.length; i++)
      for (let j = i + 1; j < els.length; j++) {
        if (els[i]!.contains(els[j]!) || els[j]!.contains(els[i]!)) continue;
        const a = els[i]!.getBoundingClientRect();
        const b = els[j]!.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
          out.push(`"${els[i]!.textContent?.trim().slice(0, 25)}" overlaps "${els[j]!.textContent?.trim().slice(0, 25)}"`);
      }
    return out;
  }, selector);
}

for (const { lang, theme, width, height } of CONFIGS)
  test.describe(`board ${lang} ${theme} ${width}`, () => {
    test.use({ viewport: { width, height } });
    const shot = (page: Page, name: string) => page.screenshot({ path: `e2e/.shots/board-${name}-${lang}-${theme}-${width}.png` });

    test("kanban: people, right rail tabs, collapse", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await expect(page.locator(".kanban .column")).toHaveCount(5);
      const people = page.locator(".board__side .agent--human");
      expect(await people.count(), "me plus the demo colleague").toBeGreaterThanOrEqual(2);
      await expect(people.first()).toContainText("Demo Nutzer");

      // questions tab (default)
      const tabs = page.locator(".rail__tab");
      await expect(tabs).toHaveCount(2);
      await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
      await expect(page.locator(".rail .question").first()).toBeVisible();
      await shot(page, "kanban");
      await suspects(page, lang, "kanban");
      await expectClean(page, lang, errors);

      // communication tab
      await tabs.nth(1).click();
      await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
      await expect(page.locator(".rail .feed, .rail__body > p").first()).toBeVisible();
      await page.waitForTimeout(9_000); // live messages arrive
      await expect(page.locator(".rail .feed .msg").first()).toBeVisible();
      await shot(page, "kanban-comm");
      await suspects(page, lang, "kanban-comm");
      await expectClean(page, lang, errors);

      // collapse: both tabs stay reachable from the narrow strip
      await page.locator(".rail__close").click();
      await expect(page.locator(".rail-collapsed__btn")).toHaveCount(2);
      await shot(page, "kanban-collapsed");
      await expectClean(page, lang, errors);
      await page.locator(".rail-collapsed__btn[data-tab=questions]").click();
      await expect(page.locator(".rail .question").first()).toBeVisible();
    });

    test("ticket dialog: new and existing, assignee picker lists people and agents", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await page.locator(".board__toolbar .btn--primary").click();
      const dialog = page.locator(".ticket-dialog");
      await expect(dialog).toBeVisible();
      const people = await page.evaluate(() => document.querySelectorAll(".board__side .agent--human").length);
      await expect(dialog.locator("select").last().locator("optgroup").first().locator("option")).toHaveCount(people);
      await shot(page, "ticket-new");
      await suspects(page, lang, "ticket-new");
      await clean(page, lang, errors, true);
      await dialog.locator("input").fill("Testticket");
      await dialog.locator("button[type=submit]").click();
      await expect(page.locator(".column--backlog .ticket", { hasText: "Testticket" })).toBeVisible();

      await page.locator(".column--backlog .ticket").first().click();
      await expect(dialog).toBeVisible();
      await shot(page, "ticket-edit");
      await clean(page, lang, errors, true);
      await dialog.locator("button[type=button]").nth(1).click(); // cancel
      await expect(dialog).toBeHidden();
    });

    test("agent rename and avatar dialog", async ({ page }) => {
      const errors = await open(page, lang, theme);
      const card = page.locator(".board__side .agent").first();
      await card.hover();
      await card.locator(".agent-name__edit").click();
      const dialog = page.locator(".overlay [role=dialog]");
      await expect(dialog).toBeVisible();
      await shot(page, "agent-edit");
      await suspects(page, lang, "agent-edit");
      await clean(page, lang, errors, true);
      await dialog.locator("input[type=text], input:not([type])").first().fill("Lina");
      await dialog.locator(".btn--primary").click();
      await expect(page.locator(".board__side .agent").first()).toContainText("Lina");
    });

    test("orchestrator: diagram, team node, legend, live messages", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await openOrchestrator(page);
      await expect(page.locator(".pool")).toBeVisible();
      const members = page.locator(".orch-member");
      expect(await members.count(), "every person in the Team node").toBeGreaterThanOrEqual(2);
      await expect(members.first()).toContainText("Demo Nutzer");
      // the feed is in the right rail, not below the diagram
      await page.locator(".rail__tab").nth(1).click();
      const rail = await page.locator(".rail").boundingBox();
      const canvas = await page.locator(".orch__canvas").boundingBox();
      expect(rail!.x).toBeGreaterThanOrEqual(canvas!.x + canvas!.width - 1);
      await page.waitForTimeout(500);
      await shot(page, "orchestrator");
      await suspects(page, lang, "orchestrator");
      await expectClean(page, lang, errors);
      expect(await overlaps(page, ".orch__legend li, .orch__zoom"), "legend").toEqual([]);

      // live: messages travel along the connections; their labels never cover each other or a node
      await page.waitForTimeout(9_000);
      await shot(page, "orchestrator-live");
      await suspects(page, lang, "orchestrator-live");
      await expectClean(page, lang, errors);
      expect(await overlaps(page, ".flight-label, .orch-node"), "flight labels").toEqual([]);
    });

    test("orchestrator: zoom, pan, fit, drag & drop while zoomed", async ({ page }) => {
      const errors = await open(page, lang, theme);
      await openOrchestrator(page);
      const fitted = await zoom(page);
      expect(fitted).toBeGreaterThan(0.3);
      await expect(page.locator(".orch__zoom-value")).toHaveText(`${Math.round(fitted * 100)} %`);

      // buttons
      await page.locator(".orch__zoom .icon-btn").last().click();
      expect(await zoom(page)).toBeGreaterThan(fitted);
      await page.locator(".orch__zoom .icon-btn").first().click();
      await page.locator(".orch__zoom .icon-btn").first().click();
      expect(await zoom(page)).toBeLessThan(fitted);

      // fit
      await page.locator(".orch__zoom-fit").click();
      expect(await zoom(page)).toBeCloseTo(fitted, 3);

      // ctrl + wheel zooms around the cursor
      const p = (await emptyPoint(page))!;
      expect(p).not.toBeNull();
      await page.mouse.move(p.x, p.y);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -300);
      await page.keyboard.up("Control");
      await expect.poll(() => zoom(page)).toBeGreaterThan(fitted);

      // dragging empty canvas pans
      const q = (await emptyPoint(page))!;
      const before = await translate(page);
      await page.mouse.move(q.x, q.y);
      await page.mouse.down();
      await page.mouse.move(q.x + 60, q.y + 40, { steps: 5 });
      await page.mouse.up();
      const after = await translate(page);
      expect(after.x - before.x).toBeCloseTo(60, 0);
      expect(after.y - before.y).toBeCloseTo(40, 0);

      // double-click on empty canvas fits again
      const r = (await emptyPoint(page))!;
      await page.mouse.dblclick(r.x, r.y);
      expect(await zoom(page)).toBeCloseTo(fitted, 3);

      // zoomed in: a real mouse drag from the task pool onto a node still assigns the ticket
      await page.locator(".orch__zoom .icon-btn").last().click();
      await page.locator(".orch__zoom .icon-btn").last().click();
      const k = await zoom(page);
      expect(k).toBeGreaterThan(fitted);
      await shot(page, "orchestrator-zoomed");
      await expectClean(page, lang, errors);
      const card = page.locator(".pool-card").first();
      const key = (await card.locator(".ticket__key").innerText()).trim();
      const pm = page.locator(".orch-node--lead");
      await card.dragTo(pm);
      await expect(pm).toContainText(key);
      expect(await zoom(page)).toBeCloseTo(k, 3);
      expect(errors).toEqual([]);
    });

    test("answer a question", async ({ page }) => {
      const errors = await open(page, lang, theme);
      const q = page.locator(".rail .question").first();
      const text = await q.locator(".question__text").innerText();
      await q.locator(".question__option").first().click();
      await expect(page.locator(".rail .question", { hasText: text })).toHaveCount(0);
      await page.locator(".answered summary").click();
      await expect(page.locator(".answered__item", { hasText: text })).toBeVisible();
      await shot(page, "answered");
      await expectClean(page, lang, errors);
    });

    test("drag tickets: to a column, onto an agent, onto a person, onto a diagram node", async ({ page }) => {
      const errors = await open(page, lang, theme);
      const done = page.locator(".column--done .ticket");
      const before = await done.count();
      const key = await page.locator(".column--backlog .ticket .ticket__key").first().innerText();
      await drag(page, `.column--backlog .ticket:has-text("${key}")`, ".column--done");
      await expect(done).toHaveCount(before + 1);

      const agentName = await page.locator(".board__side .agent .agent-name__text strong").first().innerText();
      const target = await page.locator(".column--backlog .ticket .ticket__key").first().innerText();
      await drag(page, `.column--backlog .ticket:has-text("${target}")`, ".board__side .agent");
      await expect(page.locator(".ticket", { hasText: target }).locator(".assignee")).toContainText(agentName);

      // onto the last person in the team rail: the ticket shows that person
      const person = page.locator(".board__side .agent--human").last();
      const name = (await person.getAttribute("data-member"))!;
      const third = key; // the ticket moved to "done" above
      await drag(page, `.column--done .ticket:has-text("${third}")`, `.board__side .agent--human[data-member="${name}"]`);
      await expect(page.locator(".ticket", { hasText: third }).locator(".assignee[data-kind=human]")).toContainText(name);

      // a fresh unassigned ticket for the task pool (the drags above used up the backlog)
      await page.locator(".board__toolbar .btn--primary").click();
      await page.locator(".ticket-dialog input").fill("Pooltest");
      await page.locator(".ticket-dialog button[type=submit]").click();
      await openOrchestrator(page);
      const node = page.locator(".orch-node:not(.orch-node--team)").last();
      const agent = await node.locator(".agent-name__text strong").innerText();
      const poolKey = await page.locator(".pool-card", { hasText: "Pooltest" }).locator(".ticket__key").innerText();
      await drag(page, `.pool-card:has-text("${poolKey}")`, ".orch-node:not(.orch-node--team) >> nth=-1");
      await page.locator(".rail__tab").nth(1).click();
      await expect(page.locator(".rail .feed .msg").first()).toContainText(agent);
      expect(errors).toEqual([]);
    });

    test("language switch keeps every control's size", async ({ page }) => {
      await freeze(page);
      await open(page, lang, theme);
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
      expect(await languageSizeChanges(page, SIZE_SELECTOR), "kanban").toEqual([]);
      await page.locator(".rail__tab").nth(1).click();
      expect(await languageSizeChanges(page, SIZE_SELECTOR), "kanban, communication").toEqual([]);
      // dialogs cover the language toggle: measure the dialog in one language, switch with it closed, measure again
      const dialogSizes = async () => {
        await page.locator(".board__toolbar .btn--primary").click();
        const sizes = await page.locator(".ticket-dialog button, .ticket-dialog .field").evaluateAll((els) =>
          els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`),
        );
        await page.locator(".ticket-dialog button[type=button]").first().click();
        await expect(page.locator(".ticket-dialog")).toBeHidden();
        return sizes;
      };
      const before = await dialogSizes();
      await languageSizeChanges(page, SIZE_SELECTOR);
      expect(await dialogSizes(), "ticket dialog").toEqual(before);
      await openOrchestrator(page);
      expect(await languageSizeChanges(page, SIZE_SELECTOR), "orchestrator").toEqual([]);
    });
  });
