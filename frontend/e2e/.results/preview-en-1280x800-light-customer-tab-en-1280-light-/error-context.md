# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: preview.spec.ts >> en 1280x800 light >> customer tab (en-1280-light)
- Location: e2e\preview.spec.ts:261:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.customer__msg').filter({ hasText: 'Herr Maier' }).locator('.customer__impact')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('.customer__msg').filter({ hasText: 'Herr Maier' }).locator('.customer__impact') with timeout 5000ms
  - waiting for locator('.customer__msg').filter({ hasText: 'Herr Maier' }).locator('.customer__impact')

```

# Test source

```ts
  189 |         // the whole team is listed: you, the demo colleague (simulated, online) with what she is doing
  190 |         const team = page.locator(".pmenu__team li");
  191 |         await expect(team.first()).toContainText("Demo Nutzer");
  192 |         const lena = page.locator('.pmenu__team li[data-member="Lena Berger"]');
  193 |         await expect(lena).toBeVisible();
  194 |         await expect(lena.locator(".pmenu__person--on")).toBeVisible();
  195 |         await expect(lena.locator(".pmenu__text .small")).not.toBeEmpty();
  196 |         await expect(page.locator(".pmenu__btn .pmenu__person")).toHaveCount(await page.locator(".pmenu__team .pmenu__person--on").count());
  197 |         await expectCleanWithOverlay(page, lang, errors, ".pmenu__pop");
  198 |         await shot(page, `presence-${tag}`);
  199 |         await logGerman(page, lang, `presence ${tag}`);
  200 |         await page.keyboard.press("Escape");
  201 |         await expect(page.locator(".pmenu__pop")).toBeHidden();
  202 |         // (popovers close on the language toggle click, so only the closed button is compared)
  203 |         await expectStableSizes(page, ".pmenu__btn");
  204 |       });
  205 | 
  206 |       test(`preview backend flow (${tag})`, async ({ page }) => {
  207 |         const errors = await open(page, lang, PREVIEW);
  208 |         await page.locator(".pv-bar .seg button", { hasText: "Backend" }).click();
  209 |         await expect(page.locator(".flow")).toBeVisible();
  210 |         await expectClean(page, lang, errors);
  211 |         await shot(page, `backend-${tag}`);
  212 |         await logGerman(page, lang, `backend ${tag}`);
  213 |         await expectStableSizes(page);
  214 | 
  215 |         // the whole flow fits into the viewport at first
  216 |         const viewport = page.locator(".flow-viewport");
  217 |         const vp = (await viewport.boundingBox())!;
  218 |         const fitted = (await page.locator(".flow").boundingBox())!;
  219 |         expect(fitted.x).toBeGreaterThanOrEqual(vp.x - 1);
  220 |         expect(fitted.x + fitted.width).toBeLessThanOrEqual(vp.x + vp.width + 1);
  221 |         const level = page.locator(".flow-zoom__level");
  222 |         const start = await level.textContent();
  223 | 
  224 |         // + / − buttons zoom
  225 |         await page.getByRole("button", { name: tx(lang, "Vergrößern", "Zoom in") }).click();
  226 |         expect((await page.locator(".flow").boundingBox())!.width).toBeGreaterThan(fitted.width * 1.2);
  227 |         await expect(level).not.toHaveText(start!);
  228 |         await page.getByRole("button", { name: tx(lang, "Verkleinern", "Zoom out") }).click();
  229 |         await expect(level).toHaveText(start!);
  230 | 
  231 |         // Ctrl + wheel zooms at the pointer
  232 |         await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
  233 |         await page.keyboard.down("Control");
  234 |         await page.mouse.wheel(0, -200);
  235 |         await page.keyboard.up("Control");
  236 |         await expect.poll(async () => (await page.locator(".flow").boundingBox())!.width).toBeGreaterThan(fitted.width * 1.5);
  237 | 
  238 |         // dragging the background pans
  239 |         const before = (await page.locator(".flow").boundingBox())!;
  240 |         await page.mouse.move(vp.x + 12, vp.y + vp.height - 12);
  241 |         await page.mouse.down();
  242 |         await page.mouse.move(vp.x + 112, vp.y + vp.height - 52, { steps: 5 });
  243 |         await page.mouse.up();
  244 |         const after = (await page.locator(".flow").boundingBox())!;
  245 |         expect(after.x - before.x).toBeCloseTo(100, -1);
  246 |         expect(after.y - before.y).toBeCloseTo(-40, -1);
  247 | 
  248 |         // fit brings everything back
  249 |         await page.locator(".flow-zoom__fit").click();
  250 |         await expect(level).toHaveText(start!);
  251 |         await expectClean(page, lang, errors);
  252 | 
  253 |         await page.locator('.flow-node[data-area="direct"]').click();
  254 |         await expect(page.locator(".flow-node--selected")).toHaveAttribute("data-area", "direct");
  255 |         await expect(page.locator(".insp__sel h3")).toHaveText(tx(lang, "Direkt buchen", "Book directly"));
  256 |         await expect(page.locator(".insp__dl")).toBeVisible();
  257 |         await expectClean(page, lang, errors);
  258 |         await shot(page, `backend-node-${tag}`);
  259 |       });
  260 | 
  261 |       test(`customer tab (${tag})`, async ({ page }) => {
  262 |         const errors = await open(page, lang, "/p/bistro-wien/customer");
  263 |         await expect(page.locator(".customer__msg").first()).toBeVisible();
  264 |         await expectClean(page, lang, errors);
  265 |         await shot(page, `customer-${tag}`);
  266 |         await logGerman(page, lang, `customer ${tag}`);
  267 |         await expectStableSizes(page);
  268 | 
  269 |         // the earlier reply shows who checked and sent it
  270 |         await expect(page.locator('.customer__by[data-sent-by="Lena Berger"]')).toBeVisible();
  271 | 
  272 |         // approve and send the seeded draft
  273 |         const msg = page.locator(".customer__msg").first();
  274 |         const send = msg.getByRole("button", { name: tx(lang, "Senden", "Send") });
  275 |         await expect(send).toBeDisabled();
  276 |         await msg.locator(".customer__check input").check();
  277 |         await expect(send).toBeEnabled();
  278 |         await send.click();
  279 |         await expect(msg.locator(".badge--ok")).toContainText(tx(lang, "Gesendet", "Sent"), { useInnerText: true });
  280 |         await expect(msg.locator('.customer__by[data-sent-by="Demo Nutzer"]')).toBeVisible();
  281 |         await expectClean(page, lang, errors);
  282 | 
  283 |         // new message: PM agent checks it and drafts a reply
  284 |         await page.getByPlaceholder(tx(lang, "z. B. Frau Huber", "e.g. Ms Huber")).fill("Herr Maier");
  285 |         await page.locator(".customer__form textarea").fill("Können wir auch einen Gutschein anbieten?");
  286 |         await page.getByRole("button", { name: tx(lang, "Erfassen und PM-Agent prüfen lassen", "Add and let the PM agent check it") }).click();
  287 |         const fresh = page.locator(".customer__msg", { hasText: "Herr Maier" });
  288 |         await expect(fresh.locator(".customer__thinking")).toBeVisible();
> 289 |         await expect(fresh.locator(".customer__impact")).toBeVisible({ timeout: 5000 });
      |                                                          ^ Error: expect(locator).toBeVisible() failed
  290 |         await expect(fresh.locator(".customer__draft")).toHaveValue(new RegExp(tx(lang, "Guten Tag Herr Maier", "Hello Herr Maier")));
  291 |         await expectClean(page, lang, errors);
  292 |         await shot(page, `customer-draft-${tag}`);
  293 |         await logGerman(page, lang, `customer draft ${tag}`);
  294 |       });
  295 | 
  296 |       test(`log tab (${tag})`, async ({ page }) => {
  297 |         const errors = await open(page, lang, "/p/bistro-wien/log");
  298 |         const entries = page.locator(".log__entry");
  299 |         await expect(entries.first()).toBeVisible();
  300 |         const all = await entries.count();
  301 |         await expectClean(page, lang, errors);
  302 |         await shot(page, `log-${tag}`);
  303 |         await logGerman(page, lang, `log ${tag}`);
  304 |         await expectStableSizes(page);
  305 | 
  306 |         // filter by person: only Lena's entries, then everyone again
  307 |         const lena = page.locator('.log__chip[data-person="Lena Berger"]');
  308 |         await lena.click();
  309 |         await expect(lena).toHaveAttribute("aria-pressed", "true");
  310 |         const mine = await entries.count();
  311 |         expect(mine).toBeGreaterThan(0);
  312 |         expect(mine).toBeLessThan(all);
  313 |         for (const who of await entries.locator(".log__body strong").allTextContents()) expect(who).toBe("Lena Berger");
  314 |         await expectClean(page, lang, errors);
  315 |         await shot(page, `log-person-${tag}`);
  316 |         await lena.click();
  317 |         await expect(entries).toHaveCount(all);
  318 | 
  319 |         // each filter shows only its kind; "Alle" restores everything
  320 |         for (const kind of ["freigabe", "antwort", "zuweisung", "agent", "kunde"]) {
  321 |           const chip = page.locator(".log__chips").first().locator(".log__chip").nth(["freigabe", "antwort", "zuweisung", "agent", "kunde"].indexOf(kind) + 1);
  322 |           await chip.click();
  323 |           await expect(chip).toHaveClass(/log__chip--active/);
  324 |           const n = await entries.count();
  325 |           expect(await page.locator(`.log__entry--${kind}`).count()).toBe(n);
  326 |           if (n === 0) await expect(page.locator(".log__empty")).toBeVisible();
  327 |           await expectClean(page, lang, errors);
  328 |         }
  329 |         await page.locator(".log__chips").first().locator(".log__chip").first().click();
  330 |         await expect(entries).toHaveCount(all);
  331 | 
  332 |         // export downloads a Markdown file
  333 |         const [download] = await Promise.all([
  334 |           page.waitForEvent("download"),
  335 |           page.getByRole("button", { name: tx(lang, "Als Markdown exportieren", "Export as Markdown") }).click(),
  336 |         ]);
  337 |         expect(download.suggestedFilename()).toBe(tx(lang, "protokoll-bistro-wien.md", "log-bistro-wien.md"));
  338 |       });
  339 |     });
  340 |   }
  341 | 
  342 | // Switching the language at runtime re-renders the preview without a reload.
  343 | test("language toggle switches the preview live", async ({ page }) => {
  344 |   const errors = await openTab(page, "de", PREVIEW);
  345 |   await expect(page.getByRole("tab", { name: "Abnahme" })).toBeVisible();
  346 |   await page.locator(".lang-toggle button", { hasText: "EN" }).click();
  347 |   await expect(page.getByRole("tab", { name: "Review" })).toBeVisible();
  348 |   await expect(page.locator(".pnav__item--layer").first()).toHaveText(/Heading/);
  349 |   await expect(page.locator(".pv-bar")).toContainText("Share");
  350 |   await page.locator(".lang-toggle button", { hasText: "DE" }).click();
  351 |   await expect(page.getByRole("tab", { name: "Abnahme" })).toBeVisible();
  352 |   expect(errors).toEqual([]);
  353 | });
  354 | 
```