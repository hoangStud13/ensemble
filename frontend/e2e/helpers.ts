// Shared e2e helpers: start logged in with fresh demo data, and audit a page for layout problems.
import { expect, type Page } from "@playwright/test";

export type Lang = "de" | "en";
export const LANGS: Lang[] = ["de", "en"];
export type Theme = "light" | "dark";
export const THEMES: Theme[] = ["light", "dark"];

/** Fresh demo state, logged in as "Demo Nutzer", in the given language and theme; then opens `route` (hash route, e.g. "/projects"). */
export async function start(page: Page, lang: Lang, route = "/projects", theme: Theme = "light") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/WebSocket|ws:\/\/|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.goto("/");
  await page.evaluate(
    ([l, th]) => {
      localStorage.clear();
      localStorage.setItem("ensemble:lang", l);
      localStorage.setItem("ensemble:theme", th);
    },
    [lang, theme] as const,
  );
  await page.reload();
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("ensemble:v1")!);
    s.user = { name: "Demo Nutzer", email: "demo@ensemble.at" };
    localStorage.setItem("ensemble:v1", JSON.stringify(s));
  });
  // leave the page first: a hash-only goto would keep the logged-out app in memory and redirect
  await page.goto("about:blank");
  await page.goto("/#" + route);
  await page.reload();
  await page.waitForLoadState("networkidle");
  return errors;
}

/**
 * Finds layout problems on the current screen:
 * - text that sticks out of its box (card, button, badge, …) or is cut off without an ellipsis
 * - visible text lines lying on top of each other
 * - buttons/links/inputs in the viewport that are covered by something else
 * - horizontal page overflow
 * - (English) German UI strings without a translation
 */
export async function audit(page: Page, lang: Lang): Promise<string[]> {
  await page.waitForTimeout(300); // let transitions settle
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const vw = innerWidth;
    const vh = innerHeight;
    const desc = (el: Element) => {
      const cls = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      return `<${el.tagName.toLowerCase()}${cls}>`;
    };
    const visible = (el: Element) => {
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none") return false;
      for (let a: Element | null = el; a; a = a.parentElement) if (getComputedStyle(a).opacity === "0") return false;
      return true;
    };
    const isBox = (el: Element) => {
      const s = getComputedStyle(el);
      const border = ["Top", "Right", "Bottom", "Left"].some(
        (side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && s.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none",
      );
      const bg = s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent";
      return border || bg || ["BUTTON", "INPUT", "SELECT", "TEXTAREA", "BODY"].includes(el.tagName);
    };

    if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls horizontally (${document.documentElement.scrollWidth}px > ${vw}px)`);

    // collect visible text pieces
    type Piece = { el: Element; rect: DOMRect; text: string };
    const pieces: Piece[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el || !visible(el) || el.closest("svg, script, style, [aria-hidden=true]")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const rect of range.getClientRects()) {
        if (rect.width < 1 || rect.height < 1) continue;
        if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
        pieces.push({ el, rect, text });
      }
    }

    for (const p of pieces) {
      // is this text actually on top (not covered by a dialog etc.)?
      const cx = Math.min(vw - 1, Math.max(0, p.rect.left + p.rect.width / 2));
      const cy = Math.min(vh - 1, Math.max(0, p.rect.top + p.rect.height / 2));
      const top = document.elementFromPoint(cx, cy);
      if (!top || !(p.el === top || p.el.contains(top) || top.contains(p.el))) continue;

      for (let a: Element | null = p.el; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a);
        const clips = s.overflowX !== "visible" || s.overflowY !== "visible";
        if (!clips && !isBox(a)) continue;
        if (clips && (s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowY === "auto" || s.overflowY === "scroll")) break; // scrollable: fine
        const b = a.getBoundingClientRect();
        const tol = 1.5;
        const outside = p.rect.left < b.left - tol || p.rect.right > b.right + tol || p.rect.top < b.top - tol || p.rect.bottom > b.bottom + tol;
        if (outside) {
          const ellipsis = getComputedStyle(p.el).textOverflow === "ellipsis" || s.textOverflow === "ellipsis";
          if (!(clips && ellipsis)) out.push(`text ${clips ? "cut off" : "outside its box"}: "${p.text.slice(0, 40)}" in ${desc(p.el)} box ${desc(a)}`);
        }
        break;
      }
    }

    // text contrast against its effective background (catches hard-coded colors in dark mode).
    // Containers that keep their own fixed look in both themes (pixel office, customer website) carry data-theme-exempt.
    // computed colors come as rgb()/rgba() (0–255) or, from color-mix(), as color(srgb r g b / a) with 0–1 channels
    const rgb = (c: string) => {
      const n = (c.match(/[\d.]+/g) ?? []).map(Number);
      return c.startsWith("color(srgb") ? [n[0]! * 255, n[1]! * 255, n[2]! * 255, n[3] ?? 1] : n;
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const bgOf = (el: Element | null): number[] => {
      for (let a = el; a; a = a.parentElement) {
        const c = rgb(getComputedStyle(a).backgroundColor);
        if (c.length >= 3 && (c[3] ?? 1) > 0.5) return c;
      }
      return rgb(getComputedStyle(document.body).backgroundColor);
    };
    const seenContrast = new Set<Element>();
    for (const p of pieces) {
      if (seenContrast.has(p.el) || p.el.closest("[data-theme-exempt], button:disabled, [aria-disabled=true]")) continue;
      seenContrast.add(p.el);
      if (getComputedStyle(p.el).backgroundImage !== "none") continue;
      const fg = rgb(getComputedStyle(p.el).color);
      if ((fg[3] ?? 1) < 0.5) continue;
      const l1 = lum(fg);
      const l2 = lum(bgOf(p.el));
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (ratio < 3) out.push(`low contrast ${ratio.toFixed(1)}: "${p.text.slice(0, 30)}" in ${desc(p.el)}`);
    }

    // overlapping text lines
    for (let i = 0; i < pieces.length; i++)
      for (let j = i + 1; j < pieces.length; j++) {
        const a = pieces[i]!.rect;
        const b = pieces[j]!.rect;
        if (pieces[i]!.el === pieces[j]!.el) continue;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 2 && h > 3 && w * h > 0.25 * Math.min(a.width * a.height, b.width * b.height)) {
          const ta = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
          const tb = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          const onTopA = ta && (pieces[i]!.el.contains(ta) || ta.contains(pieces[i]!.el));
          const onTopB = tb && (pieces[j]!.el.contains(tb) || tb.contains(pieces[j]!.el));
          if (onTopA && onTopB) out.push(`text overlaps: "${pieces[i]!.text.slice(0, 30)}" and "${pieces[j]!.text.slice(0, 30)}"`);
        }
      }

    // covered controls
    for (const el of document.querySelectorAll("button, a[href], input, select, textarea, summary, [role=button]")) {
      if ((el as HTMLButtonElement).disabled || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) continue;
      if ((el as HTMLInputElement).type === "file" || (el as HTMLInputElement).type === "hidden") continue;
      // skip controls whose center is clipped away by an overflow container (e.g. panned diagram nodes)
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let clipped = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const st = getComputedStyle(a);
        if (st.overflowX === "visible" && st.overflowY === "visible") continue;
        const b = a.getBoundingClientRect();
        if (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom) {
          clipped = true;
          break;
        }
      }
      if (clipped) continue;
      const hit = document.elementFromPoint(cx, cy);
      if (!hit) continue;
      const ok = el === hit || el.contains(hit) || hit.contains(el) || (hit instanceof HTMLLabelElement && hit.control === el) || hit.closest("label")?.contains(el);
      if (!ok) out.push(`control covered: ${desc(el)} "${(el.textContent ?? "").trim().slice(0, 30)}" under ${desc(hit)}`);
    }
    return [...new Set(out)];
  });
  if (lang === "en") {
    const missing = await page.evaluate(() => [...((window as unknown as { __i18nMissing?: Set<string> }).__i18nMissing ?? [])]);
    problems.push(...missing.map((m) => `missing English: "${m}"`));
  }
  return problems;
}

/** Audit and fail with the full list of problems. */
export async function expectClean(page: Page, lang: Lang, errors: string[]) {
  const problems = await audit(page, lang);
  expect([...problems, ...errors], "layout/console problems").toEqual([]);
}

/**
 * English mode: visible texts that still look German (umlauts or common German words).
 * Not asserted, because demo project data (ticket titles, Second Brain notes) stays German;
 * print it and translate whatever is UI text.
 */
export async function germanSuspects(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const words = /\b(der|die|das|und|oder|mit|für|nicht|noch|keine?|kein|zum|zur|auf|ist|wird|werden|hier|alle|neue?s?|ziehen|wählen|hinzufügen|bearbeiten|speichern|abbrechen|schließen|zurück|weiter|offen|erledigt|frei|von|bis|nach|aus|im|am|ein|eine|einen)\b/i;
    const out = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el || el.closest("script, style")) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      if (/[äöüÄÖÜß]/.test(text) || words.test(text)) out.add(text.slice(0, 80));
    }
    for (const el of document.querySelectorAll("[placeholder], [title], [aria-label]")) {
      for (const attr of ["placeholder", "title", "aria-label"]) {
        const v = el.getAttribute(attr);
        if (v && (/[äöüÄÖÜß]/.test(v) || words.test(v))) out.add(`[${attr}] ${v.slice(0, 80)}`);
      }
    }
    return [...out];
  });
}

/** Controls whose size must not depend on the language (see components/T.tsx). */
export const STABLE_SELECTOR = "button, a.tab, [role=tab], .badge, .seg > *, .lang-toggle, .theme-toggle, summary";

async function measure(page: Page, selector: string) {
  return page.evaluate((sel) => {
    return [...document.querySelectorAll(sel)]
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { text: (el.textContent ?? "").trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter((b) => b.w > 0 && b.h > 0);
  }, selector);
}

/**
 * Switches DE <-> EN with the toggle in the top bar and lists every control (STABLE_SELECTOR or
 * `selector`) whose width or height changed. Leaves the page in the other language afterwards.
 */
export async function languageSizeChanges(page: Page, selector = STABLE_SELECTOR): Promise<string[]> {
  const before = await measure(page, selector);
  const current = await page.evaluate(() => document.documentElement.lang);
  await page.locator(".lang-toggle button", { hasText: current === "de" ? "EN" : "DE" }).first().click();
  await page.waitForTimeout(200);
  const after = await measure(page, selector);
  if (before.length !== after.length) return [`number of controls changed: ${before.length} -> ${after.length}`];
  const out: string[] = [];
  before.forEach((b, i) => {
    const a = after[i]!;
    if (Math.abs(a.w - b.w) > 1 || Math.abs(a.h - b.h) > 1) out.push(`size changed: "${b.text}" ${b.w}x${b.h} -> "${a.text}" ${a.w}x${a.h}`);
  });
  return out;
}

/**
 * Popovers float over the page by design, so whatever lies under
 * them counts as "covered" in the audit. Only "covered by <element of the overlay>" is ignored.
 */
export async function expectCleanWithOverlay(page: Page, lang: Lang, errors: string[], overlay: string) {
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
