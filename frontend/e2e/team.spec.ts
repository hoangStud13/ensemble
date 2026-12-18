// Team presence: two people in the same project see each other, and what the other one is doing.
// Needs the realtime backend (:8787, proxied at /ws).
import { expect, test, type Page } from "@playwright/test";
import { start } from "./helpers";

const BASE = "/p/bistro-wien";

/** Logs in as `name` (start() logs in as "Demo Nutzer") and opens `tab`. */
async function login(page: Page, name: string, tab: string) {
  await start(page, "de", `${BASE}/${tab}`);
  await page.evaluate((n) => {
    const s = JSON.parse(localStorage.getItem("ensemble:v1")!);
    s.user = { name: n, email: "b@ensemble.at" };
    localStorage.setItem("ensemble:v1", JSON.stringify(s));
  }, name);
  await page.reload();
  if (!page.url().endsWith(`#${BASE}/${tab}`)) await page.evaluate((r) => (location.hash = r), `${BASE}/${tab}`);
  await expect(page.locator(`.tab--active[href="#${BASE}/${tab}"]`)).toBeVisible();
}

async function teamRow(page: Page, name: string) {
  const btn = page.locator(".pmenu__btn");
  if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  return page.locator(`.pmenu__team li[data-member="${name}"]`);
}

// The live room holds 5 windows; other spec files running in parallel can fill it for a moment.
test.describe.configure({ retries: 2 });

test("two users see each other and their tab", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await start(a, "de", `${BASE}/preview`);
  await expect(a.locator(".pmenu__btn")).toBeVisible();
  await expect(a.locator(".pmenu .status--online")).toBeVisible({ timeout: 20_000 });

  // B joins on the log tab: A sees B online with "liest das Protokoll"
  await login(b, "Max Muster", "log");
  const row = await teamRow(a, "Max Muster");
  await expect(row).toBeVisible({ timeout: 5000 });
  await expect(row).toContainText("liest das Protokoll", { timeout: 5000 });

  // B switches to the board, A follows along
  await b.evaluate((r) => (location.hash = r), `${BASE}/board`);
  await expect(row).toContainText("ist im Board", { timeout: 5000 });

  // B opens the preview backend view
  await b.evaluate((r) => (location.hash = r), `${BASE}/preview`);
  await b.locator(".pv-bar .seg button", { hasText: "Backend" }).click();
  await expect(row).toContainText("ist in der Vorschau (Backend)", { timeout: 5000 });
  await expect(row.locator(".btn")).toBeVisible(); // A is on frontend: "Ansehen" jumps there
  await row.locator(".btn").click();
  await expect(a.locator(".flow")).toBeVisible();

  // B sees A as well, and the simulated demo colleague
  const back = await teamRow(b, "Demo Nutzer");
  await expect(back).toContainText("ist in der Vorschau", { timeout: 5000 });
  await expect(b.locator('.pmenu__team li[data-member="Lena Berger"]')).toContainText(/Vorschau|Rückfrage|Freigabe|Nachricht|Second Brain/);

  // B leaves: A no longer sees B online
  await b.context().close();
  await expect(a.locator('.pmenu__team li[data-member="Max Muster"]')).toHaveCount(0, { timeout: 10_000 });
  await a.context().close();
});
