// Deterministic checks of a built site. They run without executing any generated code (the
// server never evaluates model output) and go into the QA agent's prompt as facts.

export interface SiteFile {
  path: string;
  content: string;
}

/** Booking rule by number of guests: 1..directMax book directly, ..requestMax send a request, above: phone. */
export interface BookingRule {
  directMax: number;
  requestMax: number;
}

export type BookingDecision = "direct" | "request" | "phone" | "invalid";

/**
 * Finds a booking rule like the Bistro Wien one ("1–6 Direkt buchen, 7–12 Anfrage senden,
 * ab 13 Telefonnummer anzeigen") in the project context. Null when the context has none.
 */
export function bookingRuleFrom(text: string): BookingRule | null {
  if (!/direkt/i.test(text) || !/telefon/i.test(text)) return null;
  // A range only counts for the behaviour that follows it closely ("1–6 | Direkt buchen").
  const after = (word: string) => new RegExp(`\\b(\\d{1,3})\\s*(?:[–—-]|bis)\\s*(\\d{1,3})[^\\d\\n]{0,30}?${word}`, "i");
  const direct = after("direkt").exec(text) ?? /bis zu (\d{1,3})()[^\d\n]{0,25}?direkt/i.exec(text);
  // "direkt" and "Telefon" alone are common words; without a range for direct booking there is no rule.
  if (!direct) return null;
  const request = after("anfrage").exec(text);
  const phone = /\bab\s+(\d{1,3})[^\d\n]{0,30}?telefon/i.exec(text);
  const directMax = direct ? Number(direct[2] || direct[1]) : 6;
  const requestMax = request ? Number(request[2]) : phone ? Number(phone[1]) - 1 : 12;
  if (!(directMax >= 1 && requestMax > directMax)) return { directMax: 6, requestMax: 12 };
  return { directMax, requestMax };
}

export function decideBooking(rule: BookingRule, guests: number): BookingDecision {
  if (!Number.isInteger(guests) || guests < 1) return "invalid";
  if (guests <= rule.directMax) return "direct";
  if (guests <= rule.requestMax) return "request";
  return "phone";
}

/** The data object of a site's data.js (`var SITE = {...};`), when it is plain JSON. */
export function readSiteData(files: SiteFile[]): Record<string, unknown> | null {
  const data = files.find((f) => f.path === "data.js")?.content;
  if (!data) return null;
  const start = data.indexOf("{", data.search(/SITE\s*=/));
  const end = data.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(data.slice(start, end + 1));
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const SKIP_REF = /^(#|mailto:|tel:|data:|javascript:)/i;

/** Broken references between site files, absolute paths and requests to other hosts. */
export function checkLinks(files: SiteFile[]): string[] {
  const paths = new Set(files.map((f) => f.path));
  const problems: string[] = [];
  for (const f of files.filter((x) => x.path.endsWith(".html"))) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : "";
    for (const tag of f.content.match(/<(script|link|img|a|iframe|source)\b[^>]*>/gi) ?? []) {
      const name = /^<(\w+)/.exec(tag)![1]!.toLowerCase();
      for (const m of tag.matchAll(/\b(src|href)\s*=\s*["']([^"']*)["']/gi)) {
        const ref = m[2]!.trim();
        if (!ref || SKIP_REF.test(ref)) continue;
        if (/^(https?:)?\/\//i.test(ref)) {
          // A plain link to another site is navigation; loading code, styles or images from there is a request.
          if (name !== "a") problems.push(`${f.path}: lädt ${ref} von einem fremden Server (nicht erlaubt).`);
          continue;
        }
        if (ref.startsWith("/")) {
          problems.push(`${f.path}: absoluter Pfad ${ref}, in der Vorschau nicht erreichbar (relativen Pfad verwenden).`);
          continue;
        }
        const target = (dir + ref.split(/[?#]/)[0]!).replace(/^\.\//, "");
        if (target && !paths.has(target)) problems.push(`${f.path}: verweist auf ${target}, die Datei fehlt.`);
      }
    }
  }
  if (!paths.has("index.html")) problems.push("index.html fehlt (Einstieg der Seite).");
  return [...new Set(problems)];
}

export interface BookingCheck {
  ok: boolean;
  lines: string[];
}

/**
 * Compares the booking limits in data.js (SITE.booking.directMax / requestMax) with the rule from
 * the knowledge base at the boundaries. Null when the site does not keep its rule as data.
 */
export function checkBookingData(files: SiteFile[], rule: BookingRule): BookingCheck | null {
  const booking = readSiteData(files)?.booking as Partial<BookingRule> | undefined;
  if (!booking || typeof booking.directMax !== "number" || typeof booking.requestMax !== "number") return null;
  const site: BookingRule = { directMax: booking.directMax, requestMax: booking.requestMax };
  const cases = [1, rule.directMax, rule.directMax + 1, rule.requestMax, rule.requestMax + 1];
  const label: Record<BookingDecision, string> = { direct: "direkt buchen", request: "Anfrage", phone: "Telefon", invalid: "ungültig" };
  let ok = files.some((f) => f.path === "booking.js");
  const lines = ok ? [] : ["booking.js fehlt."];
  for (const g of [...new Set(cases)]) {
    const want = decideBooking(rule, g);
    const got = decideBooking(site, g);
    if (want !== got) ok = false;
    lines.push(`${g} Gäste: erwartet ${label[want]}, laut data.js ${label[got]} ${want === got ? "✓" : "✗"}`);
  }
  return { ok, lines };
}

/** All automatic checks as text lines for the QA prompt and the scripted QA. */
export function automaticChecks(files: SiteFile[], contextText: string): { ok: boolean; lines: string[] } {
  const lines: string[] = [];
  const links = checkLinks(files);
  lines.push(links.length ? `Verweise: ${links.length} Problem(e)` : "Verweise: alle verlinkten Dateien vorhanden, keine externen Anfragen.");
  lines.push(...links.map((p) => `- ${p}`));
  const rule = bookingRuleFrom(contextText);
  let ok = links.length === 0;
  if (rule) {
    const check = checkBookingData(files, rule);
    if (!check) lines.push(`Buchungsregel (1–${rule.directMax} / ${rule.directMax + 1}–${rule.requestMax} / ab ${rule.requestMax + 1}): Grenzwerte nicht als Daten in data.js (SITE.booking) gefunden, bitte im Code nachrechnen.`);
    else {
      lines.push(`Buchungsregel an den Grenzwerten: ${check.ok ? "stimmt" : "FEHLER"}`);
      lines.push(...check.lines.map((l) => `- ${l}`));
      ok &&= check.ok;
    }
  }
  return { ok, lines };
}
