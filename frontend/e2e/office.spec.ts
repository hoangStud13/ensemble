// Pixel office in the orchestrator: clean in both languages and themes, zoom/pan, person cards with
// actions that really change the project, and the humans of the team in the scene.
import { expect, test, type Page } from "@playwright/test";
import { LANGS, THEMES, audit, germanSuspects, languageSizeChanges, start, type Lang, type Theme } from "./helpers";

const ROUTE = "/p/bistro-wien/board";
const TXT = {
  de: { orchestrator: "Orchestrator", approve: "Freigeben", back: "Zurückgeben", pick: "Ticket zuweisen", ping: "Anpingen", fit: "Einpassen" },
  en: { orchestrator: "Orchestrator", approve: "Approve", back: "Send back", pick: "Assign a ticket", ping: "Ping", fit: "Fit" },
} as const;

interface Snap {
  agents: { id: string; name: string; role: string; status: string; ticketId?: string }[];
  tickets: { id: string; key: string; status: string; role: string; assignee?: { kind: string; id: string } }[];
  questions: { id: string; agentId: string; answer?: unknown }[];
}

async function state(page: Page): Promise<Snap> {
  return page.evaluate(() => JSON.parse(localStorage.getItem("ensemble:v1")!).projects.find((p: { id: string }) => p.id === "bistro-wien"));
}

/** Changes the stored demo project and reloads, e.g. to put a ticket into review. */
async function patch(page: Page, fn: string) {
  await page.evaluate((src) => {
    const s = JSON.parse(localStorage.getItem("ensemble:v1")!);
    const p = s.projects.find((x: { id: string }) => x.id === "bistro-wien");
    new Function("p", src)(p);
    localStorage.setItem("ensemble:v1", JSON.stringify(s));
  }, fn);
  await page.reload();
  await page.waitForLoadState("networkidle");
}

async function openOffice(page: Page, lang: Lang, theme: Theme = "light", prep?: string) {
  const errors = await start(page, lang, ROUTE, theme);
  if (prep) await patch(page, prep);
  if (!(await page.locator(".board").isVisible())) await page.goto("/#" + ROUTE);
  await page.locator(".board__toolbar .segmented button", { hasText: TXT[lang].orchestrator }).click();
  await page.locator(".orch__mode button", { hasText: "Office" }).click();
  await expect(page.locator(".office__person").first()).toBeVisible();
  return errors;
}

async function shot(page: Page, name: string, lang: Lang, theme: Theme, width: number) {
  await page.screenshot({ path: `e2e/.shots/office-${name}-${lang}-${theme}-${width}.png` });
}

/** Tickets carried by walking people may cross a name tag for a moment; everything else must be clean. */
async function problems(page: Page, lang: Lang) {
  const papers = await page.evaluate(() => [...document.querySelectorAll(".office__room .office__paper")].map((e) => (e.textContent ?? "").trim().slice(0, 30)));
  return (await audit(page, lang)).filter((p) => !(p.startsWith("text overlaps") && papers.some((s) => s && p.includes(`"${s}"`))));
}

async function suspects(page: Page, lang: Lang, where: string) {
  if (lang !== "en") return;
  const s = await germanSuspects(page);
  if (s.length) console.log(`[office ${where}] german suspects:\n  ` + s.join("\n  "));
}

const pct = async (page: Page) => Number((await page.locator(".office__zoom-pct").innerText()).replace(/\D/g, ""));
const roomTransform = (page: Page) => page.locator(".office__room").evaluate((el) => (el as HTMLElement).style.transform);

const RUNS: { lang: Lang; theme: Theme; width: number; height: number }[] = [
  ...LANGS.flatMap((lang) => THEMES.map((theme) => ({ lang, theme, width: 1440, height: 900 }))),
  ...LANGS.map((lang) => ({ lang, theme: "light" as Theme, width: 1280, height: 800 })),
];

for (const { lang, theme, width, height } of RUNS)
  test.describe(`office ${lang} ${theme} ${width}`, () => {
    test.use({ viewport: { width, height } });

    test("renders clean, legend stable across languages", async ({ page }) => {
      const errors = await openOffice(page, lang, theme);
      await page.waitForTimeout(2500);
      await page.mouse.move(0, 0);
      await shot(page, "scene", lang, theme, width);
      await suspects(page, lang, "scene");
      expect([...(await problems(page, lang)), ...errors]).toEqual([]);

      // humans: me and the online demo colleague are in the office
      await expect(page.locator(".office__person.is-me")).toHaveCount(1);
      await expect(page.locator(".office__person.is-colleague")).not.toHaveCount(0);

      // the room fits into the viewport by default
      const vp = (await page.locator(".office__viewport").boundingBox())!;
      const room = (await page.locator(".office__room").boundingBox())!;
      expect(room.x).toBeGreaterThanOrEqual(vp.x - 1);
      expect(room.x + room.width).toBeLessThanOrEqual(vp.x + vp.width + 1);
      expect(room.y + room.height).toBeLessThanOrEqual(vp.y + vp.height + 1);

      // legend items and controls keep their size when the language changes
      expect(await languageSizeChanges(page, ".office__legend li, .office__bar button, .orch__mode button, .office__zone-label")).toEqual([]);
    });

    test("person cards: agent actions and humans", async ({ page }) => {
      const errors = await openOffice(page, lang, theme);
      // the agent with the open question shows its answer options
      const asking = page.locator(".office__person:has(.office__bubble--ask)").first();
      await asking.click({ force: true });
      const card = page.locator(".office__card");
      await expect(card).toBeVisible();
      await expect(card.locator(".office__opt").first()).toBeVisible();
      await page.mouse.move(0, 0);
      await shot(page, "card-question", lang, theme, width);
      expect((await problems(page, lang)).filter((p) => /office__(card|opt|pick|sec|pill|tline|q)/.test(p))).toEqual([]);
      // both directions; the second switch brings the page back to `lang`
      expect(await languageSizeChanges(page, ".office__card button")).toEqual([]);
      expect(await languageSizeChanges(page, ".office__card button")).toEqual([]);

      // card stays inside the viewport
      const vp = (await page.locator(".office__viewport").boundingBox())!;
      const box = (await card.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(vp.x);
      expect(box.y).toBeGreaterThanOrEqual(vp.y);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.x + vp.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.y + vp.height + 1);

      // Escape closes
      await page.keyboard.press("Escape");
      await expect(card).toHaveCount(0);

      // me: my card; a click outside closes it
      await page.locator(".office__person.is-me").click({ force: true });
      await expect(card).toBeVisible();
      await expect(card.locator(".office__pill--online")).toBeVisible();
      await page.locator(".office__tip").click();
      await expect(card).toHaveCount(0);

      // colleague: activity and ping
      await page.locator(".office__person.is-colleague").first().click({ force: true });
      await expect(card).toBeVisible();
      await page.mouse.move(0, 0);
      await shot(page, "card-colleague", lang, theme, width);
      expect((await problems(page, lang)).filter((p) => /office__card/.test(p))).toEqual([]);
      await card.getByRole("button", { name: TXT[lang].ping }).click();
      await expect(card).toHaveCount(0);
      await expect(page.locator(".office__toast")).toBeVisible();
      expect(errors).toEqual([]);
    });
  });

for (const lang of LANGS)
  test.describe(`office actions ${lang}`, () => {
    test("answer a question in the office", async ({ page }) => {
      const errors = await openOffice(page, lang);
      const before = await state(page);
      const q = before.questions.find((x) => !x.answer)!;
      const agent = before.agents.find((a) => a.id === q.agentId)!;
      await page.locator(`.office__person[data-person="${agent.name}"]`).click({ force: true });
      await page.locator(".office__card .office__opt").first().click();
      await expect(page.locator(".office__card")).toHaveCount(0);
      await expect(page.locator(".office__toast")).toBeVisible();
      expect((await state(page)).questions.find((x) => x.id === q.id)!.answer).toBeTruthy();
      // I walk over with the answer
      await expect(page.locator(".office__person.is-me .office__paper, .office__person.is-me .office__bubble--answer").first()).toBeVisible({ timeout: 8000 });
      expect(errors).toEqual([]);
    });

    test("approve and send back tickets in review", async ({ page }) => {
      // two backlog tickets are ready for approval, handed in by QA
      const errors = await openOffice(
        page,
        lang,
        "light",
        `const qa = p.agents.find(a => a.role === "qa");
         const open = p.tickets.filter(t => t.status === "backlog").slice(0, 2);
         for (const t of open) { t.status = "review"; t.assignee = { kind: "agent", id: qa.id }; }`,
      );
      const s = await state(page);
      const review = s.tickets.filter((t) => t.status === "review");
      expect(review.length).toBe(2);
      const qa = s.agents.find((a) => a.role === "qa")!;

      await page.locator(`.office__person[data-person="${qa.name}"]`).click({ force: true });
      const card = page.locator(".office__card");
      await expect(card.locator(".office__review")).toHaveCount(2);
      await page.mouse.move(0, 0);
      await shot(page, "card-review", lang, "light", 1440);
      await card.locator(".office__review").first().getByRole("button", { name: TXT[lang].approve }).click();
      await expect(card).toHaveCount(0);
      expect((await state(page)).tickets.find((t) => t.id === review[0]!.id)!.status).toBe("done");

      // send back with a reason, from my own card
      await page.locator(".office__person.is-me").click({ force: true });
      const item = card.locator(".office__review").first();
      await item.getByRole("button", { name: TXT[lang].back }).click();
      await item.locator("input").fill("Grenzwert 12/13 falsch");
      await item.locator("button[type=submit]").click();
      await expect(card).toHaveCount(0);
      expect((await state(page)).tickets.find((t) => t.id === review[1]!.id)!.status).toBe("doing");
      expect(errors).toEqual([]);
    });

    test("assign a backlog ticket to an idle agent", async ({ page }) => {
      const errors = await openOffice(
        page,
        lang,
        "light",
        `const pm = p.agents.find(a => a.role === "pm");
         pm.status = "idle"; delete pm.ticketId; delete pm.step;
         // no PM work in the backlog, so the simulation leaves the PM idle
         for (const t of p.tickets) if (t.status === "backlog" && t.role === "pm") t.role = "frontend";`,
      );
      const pm = (await state(page)).agents.find((a) => a.role === "pm")!;
      await page.locator(`.office__person[data-person="${pm.name}"]`).click({ force: true });
      const card = page.locator(".office__card");
      await expect(card.locator(".office__sec-title", { hasText: TXT[lang].pick }).locator("[data-on]")).toBeVisible();
      const pick = card.locator(".office__pick").first();
      const key = (await pick.locator(".ticket__key").innerText()).trim();
      await pick.click();
      await expect(card).toHaveCount(0);
      const t = (await state(page)).tickets.find((x) => x.key === key)!;
      expect(t.assignee).toEqual({ kind: "agent", id: pm.id });
      expect(t.status).toBe("doing");
      expect(errors).toEqual([]);
    });

    test("zoom, pan and fit", async ({ page }) => {
      const errors = await openOffice(page, lang);
      const fit = await pct(page);
      await page.locator(".office__zoom-btn").last().click();
      expect(await pct(page)).toBeGreaterThan(fit);

      // Ctrl + wheel zooms to the cursor
      const vp = (await page.locator(".office__viewport").boundingBox())!;
      await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
      const z1 = await pct(page);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -300);
      await page.keyboard.up("Control");
      await expect.poll(() => pct(page)).toBeGreaterThan(z1);

      // drag on an empty spot pans
      const t0 = await roomTransform(page);
      await page.mouse.move(vp.x + 20, vp.y + vp.height - 20);
      await page.mouse.down();
      await page.mouse.move(vp.x + 140, vp.y + vp.height - 60, { steps: 6 });
      await page.mouse.up();
      expect(await roomTransform(page)).not.toBe(t0);

      // fit button and double click go back to the fitted view
      await page.getByRole("button", { name: TXT[lang].fit }).click();
      expect(await pct(page)).toBe(fit);
      await page.locator(".office__zoom-btn").first().click();
      expect(await pct(page)).toBeLessThan(fit);
      await page.mouse.dblclick(vp.x + 10, vp.y + 10);
      expect(await pct(page)).toBe(fit);

      // dropping a ticket onto a desk still assigns it when zoomed in
      await page.locator(".office__zoom-btn").last().click();
      const s = await state(page);
      const ticket = s.tickets.find((t) => t.status === "backlog")!;
      const fe = s.agents.find((a) => a.role === "frontend")!;
      await page.evaluate(
        ([id, owner]) => {
          const desk = [...document.querySelectorAll<HTMLElement>(".office__piece--desk")].find((d) => d.title.includes(owner!))!;
          const dt = new DataTransfer();
          dt.setData("text/plain", id!);
          for (const type of ["dragenter", "dragover", "drop"]) desk.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        },
        [ticket.id, fe.name],
      );
      await expect.poll(async () => (await state(page)).tickets.find((t) => t.id === ticket.id)!.assignee?.id).toBe(fe.id);
      expect(errors).toEqual([]);
    });
  });
