# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: team.spec.ts >> two users see each other and their tab
- Location: e2e\team.spec.ts:30:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.pmenu__btn')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('.pmenu__btn') with timeout 5000ms
  - waiting for locator('.pmenu__btn')

```

# Test source

```ts
  1  | // Team presence: two people in the same project see each other, and what the other one is doing.
  2  | // Needs the realtime backend (:8787, proxied at /ws).
  3  | import { expect, test, type Page } from "@playwright/test";
  4  | import { start } from "./helpers";
  5  | 
  6  | const BASE = "/p/bistro-wien";
  7  | 
  8  | /** Logs in as `name` (start() logs in as "Demo Nutzer") and opens `tab`. */
  9  | async function login(page: Page, name: string, tab: string) {
  10 |   await start(page, "de", `${BASE}/${tab}`);
  11 |   await page.evaluate((n) => {
  12 |     const s = JSON.parse(localStorage.getItem("ensemble:v1")!);
  13 |     s.user = { name: n, email: "b@ensemble.at" };
  14 |     localStorage.setItem("ensemble:v1", JSON.stringify(s));
  15 |   }, name);
  16 |   await page.reload();
  17 |   if (!page.url().endsWith(`#${BASE}/${tab}`)) await page.evaluate((r) => (location.hash = r), `${BASE}/${tab}`);
  18 |   await expect(page.locator(`.tab--active[href="#${BASE}/${tab}"]`)).toBeVisible();
  19 | }
  20 | 
  21 | async function teamRow(page: Page, name: string) {
  22 |   const btn = page.locator(".pmenu__btn");
  23 |   if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
  24 |   return page.locator(`.pmenu__team li[data-member="${name}"]`);
  25 | }
  26 | 
  27 | // The live room holds 5 windows; other spec files running in parallel can fill it for a moment.
  28 | test.describe.configure({ retries: 2 });
  29 | 
  30 | test("two users see each other and their tab", async ({ browser }) => {
  31 |   const a = await (await browser.newContext()).newPage();
  32 |   const b = await (await browser.newContext()).newPage();
  33 |   await start(a, "de", `${BASE}/preview`);
> 34 |   await expect(a.locator(".pmenu__btn")).toBeVisible();
     |                                          ^ Error: expect(locator).toBeVisible() failed
  35 |   await expect(a.locator(".pmenu .status--online")).toBeVisible({ timeout: 20_000 });
  36 | 
  37 |   // B joins on the log tab: A sees B online with "liest das Protokoll"
  38 |   await login(b, "Max Muster", "log");
  39 |   const row = await teamRow(a, "Max Muster");
  40 |   await expect(row).toBeVisible({ timeout: 5000 });
  41 |   await expect(row).toContainText("liest das Protokoll", { timeout: 5000 });
  42 | 
  43 |   // B switches to the board, A follows along
  44 |   await b.evaluate((r) => (location.hash = r), `${BASE}/board`);
  45 |   await expect(row).toContainText("ist im Board", { timeout: 5000 });
  46 | 
  47 |   // B opens the preview backend view
  48 |   await b.evaluate((r) => (location.hash = r), `${BASE}/preview`);
  49 |   await b.locator(".pv-bar .seg button", { hasText: "Backend" }).click();
  50 |   await expect(row).toContainText("ist in der Vorschau (Backend)", { timeout: 5000 });
  51 |   await expect(row.locator(".btn")).toBeVisible(); // A is on frontend: "Ansehen" jumps there
  52 |   await row.locator(".btn").click();
  53 |   await expect(a.locator(".flow")).toBeVisible();
  54 | 
  55 |   // B sees A as well, and the simulated demo colleague
  56 |   const back = await teamRow(b, "Demo Nutzer");
  57 |   await expect(back).toContainText("ist in der Vorschau", { timeout: 5000 });
  58 |   await expect(b.locator('.pmenu__team li[data-member="Lena Berger"]')).toContainText(/Vorschau|Rückfrage|Freigabe|Nachricht|Second Brain/);
  59 | 
  60 |   // B leaves: A no longer sees B online
  61 |   await b.context().close();
  62 |   await expect(a.locator('.pmenu__team li[data-member="Max Muster"]')).toHaveCount(0, { timeout: 10_000 });
  63 |   await a.context().close();
  64 | });
  65 | 
```