# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: preview.spec.ts >> en 1280x800 light >> log tab (en-1280-light)
- Location: e2e\preview.spec.ts:296:7

# Error details

```
Error: layout/console problems

expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 3

- Array []
+ Array [
+   "pageerror: useStore outside StoreProvider",
+ ]
```

# Test source

```ts
  85  |         if (rect.width < 1 || rect.height < 1) continue;
  86  |         if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
  87  |         pieces.push({ el, rect, text });
  88  |       }
  89  |     }
  90  | 
  91  |     for (const p of pieces) {
  92  |       // is this text actually on top (not covered by a dialog etc.)?
  93  |       const cx = Math.min(vw - 1, Math.max(0, p.rect.left + p.rect.width / 2));
  94  |       const cy = Math.min(vh - 1, Math.max(0, p.rect.top + p.rect.height / 2));
  95  |       const top = document.elementFromPoint(cx, cy);
  96  |       if (!top || !(p.el === top || p.el.contains(top) || top.contains(p.el))) continue;
  97  | 
  98  |       for (let a: Element | null = p.el; a && a !== document.body; a = a.parentElement) {
  99  |         const s = getComputedStyle(a);
  100 |         const clips = s.overflowX !== "visible" || s.overflowY !== "visible";
  101 |         if (!clips && !isBox(a)) continue;
  102 |         if (clips && (s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowY === "auto" || s.overflowY === "scroll")) break; // scrollable: fine
  103 |         const b = a.getBoundingClientRect();
  104 |         const tol = 1.5;
  105 |         const outside = p.rect.left < b.left - tol || p.rect.right > b.right + tol || p.rect.top < b.top - tol || p.rect.bottom > b.bottom + tol;
  106 |         if (outside) {
  107 |           const ellipsis = getComputedStyle(p.el).textOverflow === "ellipsis" || s.textOverflow === "ellipsis";
  108 |           if (!(clips && ellipsis)) out.push(`text ${clips ? "cut off" : "outside its box"}: "${p.text.slice(0, 40)}" in ${desc(p.el)} box ${desc(a)}`);
  109 |         }
  110 |         break;
  111 |       }
  112 |     }
  113 | 
  114 |     // text contrast against its effective background (catches hard-coded colors in dark mode).
  115 |     // Containers that keep their own fixed look in both themes (pixel office, customer website) carry data-theme-exempt.
  116 |     // computed colors come as rgb()/rgba() (0–255) or, from color-mix(), as color(srgb r g b / a) with 0–1 channels
  117 |     const rgb = (c: string) => {
  118 |       const n = (c.match(/[\d.]+/g) ?? []).map(Number);
  119 |       return c.startsWith("color(srgb") ? [n[0]! * 255, n[1]! * 255, n[2]! * 255, n[3] ?? 1] : n;
  120 |     };
  121 |     const lum = ([r, g, b]: number[]) => {
  122 |       const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  123 |       return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
  124 |     };
  125 |     const bgOf = (el: Element | null): number[] => {
  126 |       for (let a = el; a; a = a.parentElement) {
  127 |         const c = rgb(getComputedStyle(a).backgroundColor);
  128 |         if (c.length >= 3 && (c[3] ?? 1) > 0.5) return c;
  129 |       }
  130 |       return rgb(getComputedStyle(document.body).backgroundColor);
  131 |     };
  132 |     const seenContrast = new Set<Element>();
  133 |     for (const p of pieces) {
  134 |       if (seenContrast.has(p.el) || p.el.closest("[data-theme-exempt], button:disabled, [aria-disabled=true]")) continue;
  135 |       seenContrast.add(p.el);
  136 |       if (getComputedStyle(p.el).backgroundImage !== "none") continue;
  137 |       const fg = rgb(getComputedStyle(p.el).color);
  138 |       if ((fg[3] ?? 1) < 0.5) continue;
  139 |       const l1 = lum(fg);
  140 |       const l2 = lum(bgOf(p.el));
  141 |       const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  142 |       if (ratio < 3) out.push(`low contrast ${ratio.toFixed(1)}: "${p.text.slice(0, 30)}" in ${desc(p.el)}`);
  143 |     }
  144 | 
  145 |     // overlapping text lines
  146 |     for (let i = 0; i < pieces.length; i++)
  147 |       for (let j = i + 1; j < pieces.length; j++) {
  148 |         const a = pieces[i]!.rect;
  149 |         const b = pieces[j]!.rect;
  150 |         if (pieces[i]!.el === pieces[j]!.el) continue;
  151 |         const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  152 |         const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  153 |         if (w > 2 && h > 3 && w * h > 0.25 * Math.min(a.width * a.height, b.width * b.height)) {
  154 |           const ta = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
  155 |           const tb = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  156 |           const onTopA = ta && (pieces[i]!.el.contains(ta) || ta.contains(pieces[i]!.el));
  157 |           const onTopB = tb && (pieces[j]!.el.contains(tb) || tb.contains(pieces[j]!.el));
  158 |           if (onTopA && onTopB) out.push(`text overlaps: "${pieces[i]!.text.slice(0, 30)}" and "${pieces[j]!.text.slice(0, 30)}"`);
  159 |         }
  160 |       }
  161 | 
  162 |     // covered controls
  163 |     for (const el of document.querySelectorAll("button, a[href], input, select, textarea, summary, [role=button]")) {
  164 |       if ((el as HTMLButtonElement).disabled || !visible(el)) continue;
  165 |       const r = el.getBoundingClientRect();
  166 |       if (r.width < 2 || r.height < 2 || r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
  167 |       if ((el as HTMLInputElement).type === "file" || (el as HTMLInputElement).type === "hidden") continue;
  168 |       const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  169 |       if (!hit) continue;
  170 |       const ok = el === hit || el.contains(hit) || hit.contains(el) || (hit instanceof HTMLLabelElement && hit.control === el) || hit.closest("label")?.contains(el);
  171 |       if (!ok) out.push(`control covered: ${desc(el)} "${(el.textContent ?? "").trim().slice(0, 30)}" under ${desc(hit)}`);
  172 |     }
  173 |     return [...new Set(out)];
  174 |   });
  175 |   if (lang === "en") {
  176 |     const missing = await page.evaluate(() => [...((window as unknown as { __i18nMissing?: Set<string> }).__i18nMissing ?? [])]);
  177 |     problems.push(...missing.map((m) => `missing English: "${m}"`));
  178 |   }
  179 |   return problems;
  180 | }
  181 | 
  182 | /** Audit and fail with the full list of problems. */
  183 | export async function expectClean(page: Page, lang: Lang, errors: string[]) {
  184 |   const problems = await audit(page, lang);
> 185 |   expect([...problems, ...errors], "layout/console problems").toEqual([]);
      |                                                               ^ Error: layout/console problems
  186 | }
  187 | 
  188 | /**
  189 |  * English mode: visible texts that still look German (umlauts or common German words).
  190 |  * Not asserted, because demo project data (ticket titles, Second Brain notes) stays German;
  191 |  * print it and translate whatever is UI text.
  192 |  */
  193 | export async function germanSuspects(page: Page): Promise<string[]> {
  194 |   return page.evaluate(() => {
  195 |     const words = /\b(der|die|das|und|oder|mit|für|nicht|noch|keine?|kein|zum|zur|auf|ist|wird|werden|hier|alle|neue?s?|ziehen|wählen|hinzufügen|bearbeiten|speichern|abbrechen|schließen|zurück|weiter|offen|erledigt|frei|von|bis|nach|aus|im|am|ein|eine|einen)\b/i;
  196 |     const out = new Set<string>();
  197 |     const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  198 |     for (let n = walker.nextNode(); n; n = walker.nextNode()) {
  199 |       const text = n.textContent?.trim();
  200 |       const el = n.parentElement;
  201 |       if (!text || !el || el.closest("script, style")) continue;
  202 |       if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
  203 |       if (/[äöüÄÖÜß]/.test(text) || words.test(text)) out.add(text.slice(0, 80));
  204 |     }
  205 |     for (const el of document.querySelectorAll("[placeholder], [title], [aria-label]")) {
  206 |       for (const attr of ["placeholder", "title", "aria-label"]) {
  207 |         const v = el.getAttribute(attr);
  208 |         if (v && (/[äöüÄÖÜß]/.test(v) || words.test(v))) out.add(`[${attr}] ${v.slice(0, 80)}`);
  209 |       }
  210 |     }
  211 |     return [...out];
  212 |   });
  213 | }
  214 | 
  215 | /** Controls whose size must not depend on the language (see components/T.tsx). */
  216 | export const STABLE_SELECTOR = "button, a.tab, [role=tab], .badge, .seg > *, .lang-toggle, .theme-toggle, summary";
  217 | 
  218 | async function measure(page: Page, selector: string) {
  219 |   return page.evaluate((sel) => {
  220 |     return [...document.querySelectorAll(sel)]
  221 |       .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
  222 |       .map((el) => {
  223 |         const r = el.getBoundingClientRect();
  224 |         return { text: (el.textContent ?? "").trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) };
  225 |       })
  226 |       .filter((b) => b.w > 0 && b.h > 0);
  227 |   }, selector);
  228 | }
  229 | 
  230 | /**
  231 |  * Switches DE <-> EN with the toggle in the top bar and lists every control (STABLE_SELECTOR or
  232 |  * `selector`) whose width or height changed. Leaves the page in the other language afterwards.
  233 |  */
  234 | export async function languageSizeChanges(page: Page, selector = STABLE_SELECTOR): Promise<string[]> {
  235 |   const before = await measure(page, selector);
  236 |   const current = await page.evaluate(() => document.documentElement.lang);
  237 |   await page.locator(".lang-toggle button", { hasText: current === "de" ? "EN" : "DE" }).first().click();
  238 |   await page.waitForTimeout(200);
  239 |   const after = await measure(page, selector);
  240 |   if (before.length !== after.length) return [`number of controls changed: ${before.length} -> ${after.length}`];
  241 |   const out: string[] = [];
  242 |   before.forEach((b, i) => {
  243 |     const a = after[i]!;
  244 |     if (Math.abs(a.w - b.w) > 1 || Math.abs(a.h - b.h) > 1) out.push(`size changed: "${b.text}" ${b.w}x${b.h} -> "${a.text}" ${a.w}x${a.h}`);
  245 |   });
  246 |   return out;
  247 | }
  248 | 
```