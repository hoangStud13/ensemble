// Built-in demo run for when no AI endpoint is configured. Every function answers in the same
// block format as a real agent (see parse.ts), so the runner treats both the same way.
// The site is generated from the project's name, description, knowledge base, answered decisions
// and tickets: it grows ticket by ticket, and feedback rounds visibly change it.
import type { BrainFile, BuildDecision, BuildRole, BuildTask } from "../../../shared/build";
import { automaticChecks, bookingRuleFrom, checkBookingData, checkLinks, type BookingRule, type SiteFile } from "./checks";

export interface ScriptedContext {
  project: { name: string; client: string; description: string };
  brain: BrainFile[];
  decisions: BuildDecision[];
  /** All tickets of the project */
  tasks: BuildTask[];
  iteration: number;
}

export interface ScriptedPlanInput extends ScriptedContext {
  /** Feedback the plan is about (empty in the first iteration) */
  feedback: string[];
}

export interface ScriptedTicketInput extends ScriptedContext {
  ticket: BuildTask;
  /** 1 = first try, 2 = repair after a failed QA check */
  attempt: number;
  site: SiteFile[];
  names: Partial<Record<BuildRole, string>>;
}

export interface ScriptedQaInput extends ScriptedContext {
  tickets: BuildTask[];
  round: number;
  site: SiteFile[];
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function block(kind: string, arg: string, body: string): string {
  return `=== ${kind}${arg ? ` ${arg}` : ""} ===\n${body.trim()}\n`;
}

function contextText(ctx: ScriptedContext): string {
  return ctx.brain.filter((b) => b.kind !== "agent").map((b) => `${b.title}\n${b.content}`).join("\n\n");
}

/** Short statements from the context documents: the "requirements" of the demo run. */
function facts(ctx: ScriptedContext, max = 6): string[] {
  const out: string[] = [];
  for (const doc of ctx.brain.filter((b) => b.kind === "context" && b.title !== "Projektbeschreibung")) {
    for (const raw of doc.content.split(/\r?\n/)) {
      if (/^\s*([a-zA-Zäöü_]+\s*:\s|[{}[\]"|`]|---)/.test(raw)) continue;
      const line = raw
        .replace(/\[\[([^\]]+)\]\]/g, "$1")
        .replace(/^[\s>#*\-\d.)]+/, "")
        .replace(/\*\*|__|_/g, "")
        .trim();
      if (line.length < 20 || line.length > 160 || /^https?:/.test(line) || out.includes(line)) continue;
      out.push(line);
      if (out.length >= max) return out;
    }
  }
  return out;
}

const BOOKING_WORDS = /g(ä|ae)st|buchung|buchen|reserv|gruppe|tisch/i;
const BACKEND_WORDS = /daten|logik|regel|buchung|reserv|preis|formular|speicher|api/i;

// ---------- ticket kinds ----------

type Kind = "base" | "data" | "subpage" | "logic" | "form" | "check" | "doc" | "change";

function kindOf(t: BuildTask): Kind {
  const title = t.title.toLowerCase();
  if (/anmerkung|feedback/.test(title)) return "change";
  if (t.role === "pm") return "doc";
  if (t.role === "qa") return "check";
  if (/grundger|startseite|layout/.test(title)) return "base";
  if (/logik|api\.js|speicherung|booking\.js/.test(title)) return "logic";
  if (/datenmodul|data\.js|inhalte als daten/.test(title)) return "data";
  if (/formular|reservierung|buchung|kontakt|anfrage/.test(title)) return "form";
  if (/unterseite|angebot|leistung|navigation|seite/.test(title)) return "subpage";
  return t.role === "backend" ? "data" : "change";
}

const ACCENTS: [RegExp, string][] = [
  [/bordeaux|weinrot|warm/i, "#7a2335"],
  [/blau|blue|frisch/i, "#2f5bd8"],
  [/grün|gruen|green|natürlich|natuerlich/i, "#2f7d4f"],
  [/rot\b|red/i, "#b3261e"],
  [/orange/i, "#c2561a"],
  [/lila|violett|purple/i, "#6f4bd8"],
  [/dunkel|schwarz|dark/i, "#1d1d1b"],
];

function accentOf(text: string): string | null {
  for (const [re, color] of ACCENTS) if (re.test(text)) return color;
  return null;
}

interface Spec {
  name: string;
  client: string;
  description: string;
  facts: string[];
  rule: BookingRule | null;
  /** The rule as written into data.js; differs from `rule` only in the planted first-try mistake */
  siteRule: BookingRule | null;
  phone: string;
  email: string;
  times: string[];
  accent: string;
  features: Set<Kind>;
  changes: { text: string; iteration: number }[];
  iteration: number;
}

function slots(from: string, to: string): string[] {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const out: string[] = [];
  for (let m = toMin(from); m <= toMin(to) - 60; m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
}

const DONE: BuildTask["status"][] = ["qa", "review", "done"];

function spec(ctx: ScriptedContext, current?: BuildTask, attempt = 1): Spec {
  const text = contextText(ctx);
  const rule = bookingRuleFrom(text);
  const built = ctx.tasks.filter((t) => DONE.includes(t.status) || t.id === current?.id);
  const features = new Set<Kind>(["base", ...built.map(kindOf)]);
  const answered = ctx.decisions.filter((d) => d.answer);

  let accent = "#7a2335";
  let times: string[] = [];
  for (const d of answered) {
    const a = d.answer!.option;
    if (/farb|ton/i.test(d.text)) accent = accentOf(a) ?? accent;
    const ranges = [...a.matchAll(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/g)];
    if (/uhrzeit|zeit/i.test(d.text) && ranges.length) times = ranges.flatMap((r) => slots(r[1]!.padStart(5, "0"), r[2]!.padStart(5, "0")));
  }
  if (!times.length) times = slots("17:00", "22:00");

  const changes = built
    .filter((t) => kindOf(t) === "change")
    .map((t) => {
      const d = answered.find((x) => x.ticketId === t.id);
      const base = t.title.replace(/^anmerkung umsetzen:\s*/i, "");
      return { text: d ? `${base} (${d.answer!.option})` : base, iteration: t.iteration };
    });
  for (const c of changes) accent = accentOf(c.text) ?? accent;

  // The demo plants one realistic mistake on the first try of the booking logic (off by one at
  // the upper boundary), so QA's boundary check visibly sends the ticket back once.
  const planted = rule && current && kindOf(current) === "logic" && attempt === 1 && current.iteration === 1;
  return {
    name: ctx.project.name,
    client: ctx.project.client,
    description: ctx.project.description,
    facts: facts(ctx),
    rule,
    siteRule: rule && planted ? { ...rule, requestMax: rule.requestMax - 1 } : rule,
    phone: /\+\d{1,3}[\d /-]{6,}\d/.exec(text)?.[0] ?? "+43 1 234 56 78",
    email: /[\w.+-]+@[\w-]+\.[\w.]+[a-z]/i.exec(text)?.[0] ?? "",
    times,
    accent,
    features,
    changes,
    iteration: ctx.iteration,
  };
}

// ---------- site files ----------

function indexHtml(s: Spec): string {
  const f = s.features;
  const form = f.has("form");
  const booking = form && !!s.rule;
  const scripts = [
    f.has("data") || f.has("logic") ? "data.js" : "",
    f.has("logic") ? "api.js" : "",
    f.has("logic") && s.rule ? "booking.js" : "",
    "app.js",
  ].filter(Boolean);
  const nav = [
    ["start", "Start"],
    ...(f.has("subpage") ? [["angebot", "Angebot"]] : []),
    ...(form ? [[booking ? "reservierung" : "anfrage", booking ? "Reservieren" : "Anfrage"]] : []),
    ["kontakt", "Kontakt"],
  ];
  const cards = (s.facts.length ? s.facts.slice(0, 3) : ["Klar strukturiert", "Auf jedem Gerät nutzbar", "In wenigen Schritten ans Ziel"])
    .map((t, i) => `        <article class="card"><span class="card__no">0${i + 1}</span><p>${esc(t)}</p></article>`)
    .join("\n");
  const byIteration = new Map<number, string[]>();
  for (const c of s.changes) byIteration.set(c.iteration, [...(byIteration.get(c.iteration) ?? []), c.text]);
  const news = [...byIteration.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(
      ([it, items]) => `
      <section class="news" aria-label="Neu in Version ${it}">
        <h2>Neu in Version ${it}</h2>
        <ul>
${items.map((t) => `          <li>${esc(t)}</li>`).join("\n")}
        </ul>
      </section>`,
    )
    .join("");
  const cta = form ? `<a class="button" href="#${booking ? "reservierung" : "anfrage"}">${booking ? "Tisch reservieren" : "Jetzt anfragen"}</a>` : `<a class="button" href="#kontakt">Kontakt aufnehmen</a>`;

  const subpage = f.has("subpage")
    ? `
    <section class="view" id="angebot" data-view hidden>
      <h1>Angebot</h1>
      <p class="lead">Das Wichtigste für ${esc(s.client || "unsere Gäste")} auf einen Blick.</p>
      <ul class="points">
${(s.facts.length ? s.facts : [s.description || "Details folgen."]).map((t) => `        <li>${esc(t)}</li>`).join("\n")}
      </ul>
    </section>
`
    : "";

  const r = s.rule;
  const bookingView = booking
    ? `
    <section class="view" id="reservierung" data-view hidden>
      <h1>Tisch reservieren</h1>
      <ul class="rules" aria-label="Buchungsregel">
        <li><strong>1–${r!.directMax} Gäste</strong> direkt buchen</li>
        <li><strong>${r!.directMax + 1}–${r!.requestMax} Gäste</strong> Anfrage senden</li>
        <li><strong>ab ${r!.requestMax + 1} Gästen</strong> bitte anrufen</li>
      </ul>
      <form id="booking-form" class="form" novalidate>
        <label>Name<input name="name" autocomplete="name" required></label>
        <label>E-Mail<input name="email" type="email" autocomplete="email"></label>
        <label>Datum<input name="date" type="date" required></label>
        <label>Uhrzeit<select name="time" required>
${s.times.map((t) => `          <option>${t}</option>`).join("\n")}
        </select></label>
        <label>Gäste<input name="guests" type="number" min="1" max="60" value="2" required></label>
        <p class="hint" id="booking-hint" aria-live="polite"></p>
        <p class="phone" id="booking-phone" hidden>Bitte rufen Sie uns an: <a href="tel:${esc(s.phone.replace(/[^\d+]/g, ""))}">${esc(s.phone)}</a></p>
        <p class="form-note" id="form-note" aria-live="polite"></p>
        <button class="button" type="submit">Jetzt buchen</button>
      </form>
      <div id="entries" class="entries"></div>
    </section>
`
    : "";

  const contactForm =
    form && !booking
      ? `
    <section class="view" id="anfrage" data-view hidden>
      <h1>Anfrage</h1>
      <form id="contact-form" class="form" novalidate>
        <label>Name<input name="name" autocomplete="name" required></label>
        <label>E-Mail<input name="email" type="email" autocomplete="email" required></label>
        <label class="wide">Nachricht<textarea name="message" rows="4" required></textarea></label>
        <p class="form-note" id="form-note" aria-live="polite"></p>
        <button class="button" type="submit">Anfrage senden</button>
      </form>
      <div id="entries" class="entries"></div>
    </section>
`
      : "";

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${esc(s.description || s.name)}">
  <title>${esc(s.name)}</title>
  <link rel="stylesheet" href="styles.css">
${scripts.map((x) => `  <script src="${x}" defer></script>`).join("\n")}
</head>
<body>
  <header class="top">
    <a class="brand" href="#start">${esc(s.name)}</a>
    <nav aria-label="Hauptnavigation">
${nav.map(([id, label]) => `      <a href="#${id}" data-nav>${label}</a>`).join("\n")}
    </nav>
  </header>

  <main>
    <section class="view" id="start" data-view>
      <div class="hero">
        <p class="kicker">${esc(s.client || "Willkommen")}</p>
        <h1>${esc(s.name)}</h1>
        <p class="lead">${esc(s.description || "Alles Wichtige auf einen Blick.")}</p>
        ${cta}
      </div>
      <div class="cards">
${cards}
      </div>${news}
    </section>
${subpage}${bookingView}${contactForm}
    <section class="view" id="kontakt" data-view hidden>
      <h1>Kontakt</h1>
      <p class="lead">${esc(s.client || s.name)}</p>
      <p>Telefon: <a href="tel:${esc(s.phone.replace(/[^\d+]/g, ""))}">${esc(s.phone)}</a>${s.email ? `<br>E-Mail: <a href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : ""}</p>
    </section>
  </main>

  <footer class="foot">© <span id="year"></span> ${esc(s.client || s.name)} · Version ${s.iteration}</footer>
</body>
</html>
`;
}

function stylesCss(s: Spec): string {
  return `:root { --accent: ${s.accent}; --ink: #1d1d1b; --muted: #66645e; --line: #e4e2dc; --soft: #f6f4ef; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: #fff; line-height: 1.5; }
a { color: var(--accent); }
.top { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 32px; background: rgba(255,255,255,.94); border-bottom: 1px solid var(--line); }
.brand { font-weight: 700; letter-spacing: .06em; text-transform: uppercase; text-decoration: none; color: var(--ink); }
nav { display: flex; flex-wrap: wrap; gap: 6px; }
nav a { padding: 8px 14px; border-radius: 999px; text-decoration: none; color: var(--muted); }
nav a[aria-current="page"] { background: var(--soft); color: var(--accent); font-weight: 600; }
main { max-width: 900px; margin: 0 auto; padding: 40px 24px 64px; }
h1 { margin: 0 0 12px; font-size: 40px; line-height: 1.1; }
.kicker { margin: 0 0 8px; color: var(--accent); font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
.lead { margin: 0 0 24px; color: var(--muted); font-size: 18px; }
.hero { padding: 44px; border-radius: 20px; background: var(--soft); border-top: 6px solid var(--accent); }
.button { display: inline-block; padding: 12px 22px; border: 0; border-radius: 999px; background: var(--accent); color: #fff; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
.button[hidden] { display: none; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-top: 24px; }
.card { padding: 20px; border: 1px solid var(--line); border-radius: 14px; }
.card p { margin: 6px 0 0; }
.card__no { color: var(--accent); font-weight: 700; }
.news { margin-top: 24px; padding: 18px 24px; border-left: 4px solid var(--accent); background: var(--soft); border-radius: 0 14px 14px 0; }
.news h2 { margin: 0 0 8px; font-size: 16px; }
.news ul, .points { margin: 0; padding-left: 20px; }
.points li { margin-bottom: 8px; }
.rules { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin: 0 0 24px; padding: 0; list-style: none; }
.rules li { padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; }
.rules strong { display: block; color: var(--accent); }
.form { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }
label.wide, .hint, .phone, .form-note, .form .button { grid-column: 1 / -1; }
.form .button { justify-self: start; }
input, select, textarea { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; font: inherit; background: #fff; }
input:focus, select:focus, textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
.hint { margin: 0; padding: 10px 14px; border-radius: 10px; background: var(--soft); }
.phone { margin: 0; font-size: 18px; font-weight: 600; }
.form-note { margin: 0; min-height: 22px; color: var(--muted); }
.form-note.error { color: #b42318; }
.form-note.ok { color: #1f7a4d; font-weight: 600; }
.entries { margin-top: 28px; display: grid; gap: 10px; }
.entry { padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; }
.foot { padding: 20px 32px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
@media (max-width: 640px) { .form { grid-template-columns: 1fr; } h1 { font-size: 30px; } .hero { padding: 24px; } .top { padding: 12px 16px; } }
`;
}

const NAV_JS = `// Navigation: one view per hash, so the site works as plain files and feels like an app.
(function () {
  var views = [].slice.call(document.querySelectorAll("[data-view]"));
  var links = [].slice.call(document.querySelectorAll("[data-nav]"));
  function show() {
    var id = (location.hash || "#start").slice(1);
    var target = document.getElementById(id);
    if (!target || !target.hasAttribute("data-view")) id = "start";
    views.forEach(function (v) { v.hidden = v.id !== id; });
    links.forEach(function (a) {
      if (a.getAttribute("href") === "#" + id) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", show);
  show();
  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());
})();
`;

const FORM_HELPERS_JS = `
// Shared form helpers: messages and the list of what was sent from this browser.
function formNote(text, kind) {
  var note = document.getElementById("form-note");
  note.className = "form-note" + (kind ? " " + kind : "");
  note.textContent = text;
}
function renderEntries(kind, format) {
  var box = document.getElementById("entries");
  if (!box || typeof Api === "undefined") return;
  var items = Api.list(kind);
  box.innerHTML = "";
  if (!items.length) return;
  var h = document.createElement("h2");
  h.textContent = "Ihre Einträge";
  box.appendChild(h);
  items.forEach(function (item) {
    var div = document.createElement("div");
    div.className = "entry";
    div.textContent = format(item);
    box.appendChild(div);
  });
}
function saveEntry(kind, item) {
  if (typeof Api !== "undefined") Api.submit(kind, item);
}
`;

const BOOKING_FORM_JS = `
// Booking form: the rule decides per number of guests whether to book, to ask or to call.
(function () {
  var form = document.getElementById("booking-form");
  if (!form) return;
  var guests = form.elements.guests;
  var hint = document.getElementById("booking-hint");
  var phone = document.getElementById("booking-phone");
  var submit = form.querySelector("button[type=submit]");
  var rule = typeof SITE !== "undefined" && SITE.booking ? SITE.booking : null;
  var ready = rule && typeof decideBooking === "function";

  function mode() { return ready ? decideBooking(Number(guests.value), rule) : "direct"; }

  function update() {
    var m = mode();
    phone.hidden = m !== "phone";
    submit.hidden = m === "phone";
    if (m === "direct") { hint.textContent = "Direkt buchbar: Ihr Tisch ist sofort reserviert."; submit.textContent = "Jetzt verbindlich buchen"; }
    else if (m === "request") { hint.textContent = "Für " + (rule.directMax + 1) + "–" + rule.requestMax + " Gäste senden Sie uns eine Anfrage. Wir bestätigen persönlich."; submit.textContent = "Anfrage senden"; }
    else if (m === "phone") { hint.textContent = "Für Gruppen ab " + (rule.requestMax + 1) + " Gästen planen wir gemeinsam am Telefon."; }
    else { hint.textContent = "Bitte eine Gästezahl ab 1 angeben."; submit.textContent = "Jetzt buchen"; }
  }

  function format(b) { return b.date + " · " + b.time + " · " + b.guests + " Gäste · " + b.name + " · " + b.status; }

  guests.addEventListener("input", update);
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var d = new FormData(form);
    var name = String(d.get("name") || "").trim();
    var date = String(d.get("date") || "");
    var m = mode();
    if (m === "phone") return;
    if (m === "invalid") return formNote("Bitte eine gültige Gästezahl angeben.", "error");
    if (!name) return formNote("Bitte einen Namen angeben.", "error");
    if (!date) return formNote("Bitte ein Datum wählen.", "error");
    var item = { name: name, date: date, time: String(d.get("time")), guests: Number(guests.value), status: m === "direct" ? "bestätigt" : "angefragt" };
    saveEntry("bookings", item);
    formNote(m === "direct" ? "Danke, " + name + "! Ihr Tisch ist reserviert." : "Danke, " + name + "! Ihre Anfrage ist eingegangen, wir melden uns.", "ok");
    form.reset();
    update();
    renderEntries("bookings", format);
  });
  update();
  renderEntries("bookings", format);
})();
`;

const CONTACT_FORM_JS = `
// Contact form: checked in the browser, kept in this browser only.
(function () {
  var form = document.getElementById("contact-form");
  if (!form) return;
  function format(r) { return r.name + " · " + r.email + " · " + r.message.slice(0, 60); }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var d = new FormData(form);
    var name = String(d.get("name") || "").trim();
    var email = String(d.get("email") || "").trim();
    var message = String(d.get("message") || "").trim();
    if (!name) return formNote("Bitte einen Namen angeben.", "error");
    if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) return formNote("Bitte eine gültige E-Mail-Adresse angeben.", "error");
    if (message.length < 5) return formNote("Bitte eine kurze Nachricht schreiben.", "error");
    saveEntry("requests", { name: name, email: email, message: message });
    formNote("Danke, " + name + "! Ihre Anfrage ist eingegangen.", "ok");
    form.reset();
    renderEntries("requests", format);
  });
  renderEntries("requests", format);
})();
`;

function appJs(s: Spec): string {
  if (!s.features.has("form")) return NAV_JS;
  return NAV_JS + FORM_HELPERS_JS + (s.rule ? BOOKING_FORM_JS : CONTACT_FORM_JS);
}

function dataJs(s: Spec): string {
  const data: Record<string, unknown> = {
    name: s.name,
    client: s.client,
    phone: s.phone,
    email: s.email || undefined,
    times: s.times,
    facts: s.facts,
  };
  if (s.siteRule && s.features.has("logic")) data.booking = s.siteRule;
  if (s.changes.length) data.changes = s.changes;
  return `// Content and rules of the site as data, kept apart from markup and logic.\nvar SITE = ${JSON.stringify(data, null, 2)};\n`;
}

const API_JS = `// Mock API: the site is static, so entries are kept in this browser (localStorage), or in
// memory when the browser does not allow storage (e.g. inside the preview frame).
var Api = (function () {
  var memory = {};
  var prefix = "site:" + (typeof SITE !== "undefined" ? SITE.name : "demo") + ":";
  function list(kind) {
    try { return JSON.parse(window.localStorage.getItem(prefix + kind) || "[]"); }
    catch (e) { return (memory[kind] || []).slice(); }
  }
  function submit(kind, item) {
    var items = list(kind);
    item.id = Date.now().toString(36);
    item.at = new Date().toISOString();
    items.unshift(item);
    items = items.slice(0, 20);
    memory[kind] = items;
    try { window.localStorage.setItem(prefix + kind, JSON.stringify(items)); } catch (e) { /* memory only */ }
    return item;
  }
  return { list: list, submit: submit };
})();
`;

const BOOKING_JS = `// Booking rule from the knowledge base. The limits live in data.js (SITE.booking), so the rule
// changes in one place. Returns "direct", "request", "phone" or "invalid".
function decideBooking(guests, rule) {
  rule = rule || SITE.booking;
  var n = Number(guests);
  if (!Number.isInteger(n) || n < 1) return "invalid";
  if (n <= rule.directMax) return "direct";
  if (n <= rule.requestMax) return "request";
  return "phone";
}
if (typeof module !== "undefined" && module.exports) module.exports = { decideBooking: decideBooking };
`;

// ---------- turns ----------

/** The PM's plan: tickets, an optional Rückfrage, a plan note and messages. */
export function scriptedPlan(ctx: ScriptedPlanInput): string {
  const text = contextText(ctx);
  const rule = bookingRuleFrom(text);
  const it = ctx.iteration;

  if (ctx.feedback.length > 0) {
    const out: string[] = [];
    let bookingRef = "";
    ctx.feedback.slice(0, 6).forEach((f, i) => {
      const role: BuildRole = BACKEND_WORDS.test(f) ? "backend" : "frontend";
      if (!bookingRef && BOOKING_WORDS.test(f)) bookingRef = `A${i + 1}`;
      out.push(
        block(
          "TICKET",
          `A${i + 1}`,
          `Titel: Anmerkung umsetzen: ${f.slice(0, 100)}\nRolle: ${role}\nPriorität: hoch\nBeschreibung:\nDas Team hat diese Anmerkung zu Version ${it - 1} bestätigt: „${f}“.\nAkzeptanz: Die Änderung ist in Version ${it} sichtbar, alles andere funktioniert wie bisher.`,
        ),
      );
    });
    if (bookingRef) {
      out.push(block("DECISION", "", `Frage: Ab wann soll die Änderung zur Buchung gelten?\nTicket: ${bookingRef}\n- Ab sofort\n- Ab 1. Jänner`));
    }
    out.push(block("BRAIN", `Plan Iteration ${it}`, `Ziel: die ${ctx.feedback.length} bestätigte(n) Anmerkung(en) zu Version ${it - 1} umsetzen.\n\n${ctx.feedback.map((f) => `- ${f}`).join("\n")}`));
    out.push(block("MESSAGE", "team", `Iteration ${it}: ${ctx.feedback.length} Anmerkung(en) sind als Tickets auf dem Board.${bookingRef ? " Eine Rückfrage ist offen, danach geht es weiter." : ""}`));
    return out.join("") + "=== END ===\n";
  }

  const form = rule ? "Reservierungsformular" : "Kontaktformular";
  const ruleText = rule
    ? `Buchungsregel aus dem Second Brain: 1–${rule.directMax} Gäste direkt buchen, ${rule.directMax + 1}–${rule.requestMax} Gäste Anfrage senden, ab ${rule.requestMax + 1} Gästen Telefonnummer anzeigen.`
    : "";
  const tickets = [
    block("TICKET", "T1", `Titel: Grundgerüst und Startseite\nRolle: frontend\nPriorität: hoch\nBeschreibung:\nindex.html, styles.css und app.js anlegen: Kopf mit Navigation (Ansichten über den Hash), Startseite mit Kernbotschaft aus der Projektbeschreibung, Kontaktbereich.\nAkzeptanz: Alle Menüpunkte sind erreichbar, die Seite lädt nichts von fremden Servern und ist auf dem Handy lesbar.`),
    block("TICKET", "T2", `Titel: Datenmodul (data.js)\nRolle: backend\nPriorität: hoch\nAbhängig von: T1\nBeschreibung:\nInhalte (Kontakt, Zeiten, Kernaussagen) als Daten in data.js ablegen, damit Texte an einer Stelle gepflegt werden.\nAkzeptanz: index.html bindet data.js ein, die Daten stimmen mit dem Second Brain überein.`),
    block("TICKET", "T3", `Titel: Unterseite „Angebot“\nRolle: frontend\nPriorität: mittel\nAbhängig von: T1\nBeschreibung:\nEigene Ansicht mit den wichtigsten Punkten aus den Unterlagen, in der Navigation verlinkt.\nAkzeptanz: Die Ansicht ist über die Navigation erreichbar und zeigt die Punkte aus dem Second Brain.`),
    block(
      "TICKET",
      "T4",
      rule
        ? `Titel: Buchungslogik (booking.js und Mock-API)\nRolle: backend\nPriorität: hoch\nAbhängig von: T2\nBeschreibung:\n${ruleText}\nGrenzwerte als Daten in data.js (SITE.booking), Entscheidung als Funktion decideBooking(guests) in booking.js, Speicherung der Buchungen über eine kleine Mock-API (api.js).\nAkzeptanz: Die Grenzwerte ${rule.directMax}/${rule.directMax + 1} und ${rule.requestMax}/${rule.requestMax + 1} liefern das richtige Verhalten.`
        : `Titel: Formularprüfung und Speicherung (api.js)\nRolle: backend\nPriorität: hoch\nAbhängig von: T2\nBeschreibung:\nKleine Mock-API in api.js, die Anfragen im Browser speichert und wieder auflistet.\nAkzeptanz: Gesendete Anfragen erscheinen nach dem Absenden in einer Liste.`,
    ),
    block(
      "TICKET",
      "T5",
      `Titel: ${form}\nRolle: frontend\nPriorität: hoch\nAbhängig von: T1, T4\nBeschreibung:\n${rule ? `Formular mit Datum, Uhrzeit, Gästezahl und Name. ${ruleText} Der Hinweis und der Knopf ändern sich mit der Gästezahl.` : "Formular mit Name, E-Mail und Nachricht, Prüfung der Eingaben und sichtbarer Bestätigung."}\nAkzeptanz: Fehlerhafte Eingaben werden verständlich gemeldet, nach dem Absenden erscheint eine Bestätigung.`,
    ),
    block(
      "TICKET",
      "T6",
      `Titel: ${rule ? "Grenzwerte der Buchungsregel prüfen" : "Gesamtprüfung der Seite"}\nRolle: qa\nPriorität: mittel\nAbhängig von: T3, T5\nBeschreibung:\n${rule ? `Fälle 1, ${rule.directMax}, ${rule.directMax + 1}, ${rule.requestMax} und ${rule.requestMax + 1} Gäste gegen die Regel prüfen.` : "Navigation, Formular und Texte gegen die Anforderungen prüfen."}`,
    ),
    block("TICKET", "T7", `Titel: Kurzinfo für den Kunden entwerfen\nRolle: pm\nPriorität: niedrig\nAbhängig von: T5\nBeschreibung:\nKurze Nachricht an ${ctx.project.client || "den Kunden"}: was Version 1 kann und was als Nächstes kommt. Bleibt ein Entwurf, bis ein Mensch ihn geprüft hat.`),
  ];
  const decision = rule
    ? block("DECISION", "", "Frage: Welche Uhrzeiten sollen im Reservierungsformular wählbar sein?\nTicket: T5\n- Abends 17:00–22:00\n- Mittags und abends 11:30–14:30 und 17:00–22:00\n- Durchgehend 11:00–22:00")
    : block("DECISION", "", "Frage: Welche Farbwelt und Tonalität soll die Seite haben?\nTicket: T1\n- Warm und elegant (Bordeaux)\n- Frisch und modern (Blau)\n- Natürlich und ruhig (Grün)");
  const docs = ctx.brain.filter((b) => b.kind === "context").length;
  const note = block(
    "BRAIN",
    "Plan Iteration 1",
    `Ziel: ${ctx.project.description || ctx.project.name}\n\nSeiten: Start, Angebot, ${form}, Kontakt.\nReihenfolge: Grundgerüst → Daten → Logik → Formular → Angebot → Prüfung → Kundeninfo.\n${ruleText ? `\nFachregel: ${ruleText}\n` : ""}\nOffen: ${rule ? "buchbare Uhrzeiten" : "Farbwelt und Tonalität"} (Rückfrage an das Team).\nGrundlage: ${docs} Dokument(e) im Second Brain.`,
  );
  return [
    note,
    ...tickets,
    decision,
    block("MESSAGE", "frontend", "Bitte mit dem Grundgerüst starten, die Inhalte stehen im Second Brain."),
    block("MESSAGE", "backend", rule ? `Die Buchungsregel bitte exakt übernehmen: ${ruleText}` : "Die Seite bleibt statisch: Daten und Speicherung bitte komplett im Browser."),
    block("MESSAGE", "qa", rule ? `Bitte die Grenzwerte ${rule.directMax}/${rule.directMax + 1} und ${rule.requestMax}/${rule.requestMax + 1} prüfen.` : "Bitte Navigation und Formular gegen die Tickets prüfen."),
    "=== END ===\n",
  ].join("");
}

/** One agent working one ticket. */
export function scriptedTicket(input: ScriptedTicketInput): string {
  const t = input.ticket;
  const kind = kindOf(t);
  const s = spec(input, t, input.attempt);
  const qa = input.names.qa ?? "QA";
  const files: [string, string][] = [];

  if (t.role === "pm") {
    const built = input.tasks.filter((x) => x.iteration === t.iteration && x.role !== "pm").map((x) => `- ${x.title}`);
    return [
      block(
        "BRAIN",
        `Entwurf: Kundeninfo Version ${t.iteration}`,
        `> Entwurf, wird erst nach Prüfung von Umfang und Kosten durch einen Menschen verschickt.\n\nHallo ${input.project.client || "zusammen"},\n\nVersion ${t.iteration} von „${input.project.name}“ ist in Arbeit. Enthalten sind:\n${built.join("\n")}\n\nSobald unser Team die Version geprüft hat, schicken wir euch den Link zur Vorschau.\n\nViele Grüße`,
      ),
      block("MESSAGE", "team", "Der Entwurf für den Kunden liegt im Second Brain. Bitte vor dem Versand Umfang und Kosten prüfen."),
      "=== END ===\n",
    ].join("");
  }

  if (kind === "base" || kind === "subpage") files.push(["index.html", indexHtml(s)], ["styles.css", stylesCss(s)], ["app.js", appJs(s)]);
  else if (kind === "data") files.push(["data.js", dataJs(s)], ["index.html", indexHtml(s)]);
  else if (kind === "logic") {
    files.push(["data.js", dataJs(s)], ["api.js", API_JS]);
    if (s.rule) files.push(["booking.js", BOOKING_JS]);
    files.push(["index.html", indexHtml(s)]);
  } else if (kind === "form") files.push(["index.html", indexHtml(s)], ["app.js", appJs(s)], ["styles.css", stylesCss(s)]);
  else {
    // A change from feedback or an unknown ticket: page, look and, for backend tickets, data.
    if (t.role === "backend") files.push(["data.js", dataJs(s)]);
    files.push(["index.html", indexHtml(s)], ["styles.css", stylesCss(s)]);
  }
  // The base ticket comes first; later tickets only touch what they change.
  const filtered = kind === "subpage" ? files.filter(([p]) => p === "index.html") : files;

  const message =
    input.attempt > 1
      ? `${t.key} ist nachgebessert: ${kind === "logic" ? `Grenzwerte in data.js korrigiert (bis ${s.rule?.requestMax ?? "?"} Gäste Anfrage).` : "der Befund aus dem Testbericht ist behoben."} Bitte noch einmal prüfen.`
      : kind === "logic" && s.rule
        ? `${t.key}: decideBooking(guests) liegt in booking.js, die Grenzwerte in data.js. Bitte ${s.rule.directMax}/${s.rule.directMax + 1} und ${s.rule.requestMax}/${s.rule.requestMax + 1} testen.`
        : `${t.key} ist fertig: ${filtered.map(([p]) => p).join(", ")}.`;
  return [
    ...filtered.map(([p, c]) => block("FILE", p, c)),
    block("MESSAGE", "qa", `${qa}, ${message}`),
    "=== END ===\n",
  ].join("");
}

/** QA checks a batch of tickets: the automatic checks decide, the report explains. */
export function scriptedQa(input: ScriptedQaInput): string {
  const text = contextText(input);
  const rule = bookingRuleFrom(text);
  const checks = automaticChecks(input.site, text);
  const links = checkLinks(input.site);
  const booking = rule ? checkBookingData(input.site, rule) : null;
  const out: string[] = [];
  let failed = 0;

  for (const t of input.tickets) {
    const kind = kindOf(t);
    let pass = true;
    let report: string;
    if (kind === "logic" && rule) {
      pass = booking?.ok ?? false;
      report = booking
        ? `Grenzwerte gegen die Buchungsregel im Second Brain geprüft:\n${booking.lines.map((l) => `- ${l}`).join("\n")}${pass ? "" : `\nFehler: Die Grenze ${rule.requestMax}/${rule.requestMax + 1} stimmt nicht. data.js (SITE.booking.requestMax) muss ${rule.requestMax} sein.`}`
        : "Fehler: Die Grenzwerte der Buchungsregel fehlen in data.js (SITE.booking).";
    } else if (kind === "base" && links.length > 0) {
      pass = false;
      report = `Verweise geprüft, Probleme gefunden:\n${links.map((l) => `- ${l}`).join("\n")}`;
    } else if (kind === "check") {
      report = `Prüfauftrag erledigt.\n${checks.lines.join("\n")}`;
    } else if (kind === "doc") {
      report = "Entwurf gelesen: Inhalt passt zu den Tickets, als Entwurf gekennzeichnet, nicht verschickt.";
    } else if (kind === "form") {
      report = rule
        ? `Formular geprüft: Pflichtfelder, Uhrzeiten aus der Rückfrage, Hinweis und Knopf wechseln mit der Gästezahl, ab ${rule.requestMax + 1} Gästen erscheint die Telefonnummer statt des Knopfs.`
        : "Formular geprüft: leere Felder, ungültige E-Mail und zu kurze Nachricht werden gemeldet, nach dem Absenden erscheint eine Bestätigung.";
    } else if (kind === "change") {
      report = `Anmerkung „${t.title.replace(/^anmerkung umsetzen:\s*/i, "")}“ ist in Version ${t.iteration} sichtbar umgesetzt; Navigation und Formular unverändert in Ordnung.`;
    } else {
      report = `Geprüft gegen die Ticketbeschreibung: ${t.description.split("\n").find((l) => /^Akzeptanz/.test(l)) ?? "Inhalt vorhanden und erreichbar."}`;
    }
    if (!pass) failed++;
    out.push(block("RESULT", `${t.key} ${pass ? "bestanden" : "fehler"}`, report));
  }

  out.push(
    block(
      "REPORT",
      "",
      `Testbericht Version ${input.iteration}${input.round > 1 ? " (Nachprüfung)" : ""}\n\nGeprüfte Tickets: ${input.tickets.map((t) => t.key).join(", ")}\nErgebnis: ${failed === 0 ? "alle bestanden" : `${failed} mit Befund`}\n\nAutomatische Prüfungen:\n${checks.lines.join("\n")}`,
    ),
  );
  const n = input.tickets.length;
  out.push(
    block("MESSAGE", "team", failed === 0 ? (n === 1 ? `${input.tickets[0]!.key} ist bestanden.` : `Alle ${n} Tickets bestanden.`) : `${failed} Ticket(s) gehen mit Testbericht zurück.`),
  );
  return out.join("") + "=== END ===\n";
}

/** Scripted answer to a question about the built site. */
export function scriptedAnswer(question: string, pages: string[]): string {
  return `Die Seite besteht aus ${pages.length} Datei(en): ${pages.join(", ")}. Sie ist rein statisch, Formulare werden im Browser geprüft und nichts wird verschickt. Zu „${question.slice(0, 80)}“: Wenn daran etwas anders sein soll, tragt es als Anmerkung ein und bestätigt gemeinsam, dann setzen wir es in der nächsten Iteration um.`;
}
