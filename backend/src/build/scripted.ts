// Built-in demo run for when no AI endpoint is configured. It answers in the same block format
// as a real agent, so the runner treats both the same. The site is a template filled from the
// project's name, description, uploads and feedback: enough to show the whole flow without a key.
import type { BuildRole } from "../../../shared/build";

export interface TurnInput {
  role: BuildRole;
  iteration: number;
  project: { name: string; client: string; description: string };
  uploads: { name: string; content: string }[];
  feedback: string[];
  site: { path: string; content: string }[];
  /** Names of the agents by role, for messages */
  names: Partial<Record<BuildRole, string>>;
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Short statements picked from the uploads: the "requirements" of the demo run. */
function facts(input: TurnInput, max = 6): string[] {
  const out: string[] = [];
  for (const u of input.uploads) {
    for (const raw of u.content.split(/\r?\n/)) {
      const line = raw.replace(/^[\s>#*\-\d.)|]+/, "").replace(/\*\*/g, "").trim();
      if (line.length < 20 || line.length > 150 || /^https?:/.test(line) || out.includes(line)) continue;
      out.push(line);
      if (out.length >= max) return out;
    }
  }
  return out;
}

const ACCENTS: [RegExp, string][] = [
  [/blau|blue/i, "#2f5bd8"],
  [/grün|gruen|green/i, "#2f8f5b"],
  [/rot|red|wein/i, "#a3293d"],
  [/orange/i, "#d9641c"],
  [/lila|violett|purple/i, "#6f4bd8"],
  [/dunkel|schwarz|dark/i, "#1d1d1b"],
];
const DEFAULT_ACCENTS = ["#7a2335", "#2f5bd8", "#2f8f5b", "#d9641c"];

function accent(input: TurnInput): string {
  const text = input.feedback.join(" ");
  for (const [re, color] of ACCENTS) if (re.test(text)) return color;
  return DEFAULT_ACCENTS[(input.iteration - 1) % DEFAULT_ACCENTS.length]!;
}

function indexHtml(input: TurnInput, stage: "frontend" | "backend" | "qa"): string {
  const { name, client, description } = input.project;
  const list = facts(input);
  const cards = (list.length ? list.slice(0, 3) : ["Klar strukturiert", "Auf jedem Gerät nutzbar", "In wenigen Schritten zur Anfrage"])
    .map((f, i) => `        <article class="card"><span class="card__no">0${i + 1}</span><p>${esc(f)}</p></article>`)
    .join("\n");
  const points = (list.length ? list : ["Inhalte folgen aus den Kundennachrichten."]).map((f) => `          <li>${esc(f)}</li>`).join("\n");
  const news =
    input.iteration > 1 && input.feedback.length
      ? `
      <section class="news" aria-label="Neu in dieser Version">
        <h2>Neu in Version ${input.iteration}</h2>
        <ul>
${input.feedback.map((f) => `          <li>${esc(f)}</li>`).join("\n")}
        </ul>
      </section>`
      : "";
  const meta = stage === "qa" ? `\n  <meta name="description" content="${esc(description || name)}">` : "";
  const data = stage === "frontend" ? "" : `\n  <script src="data.js" defer></script>`;
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">${meta}
  <title>${esc(name)}</title>
  <link rel="stylesheet" href="styles.css">${data}
  <script src="app.js" defer></script>
</head>
<body>
  <header class="top">
    <a class="brand" href="#start">${esc(name)}</a>
    <nav aria-label="Hauptnavigation">
      <a href="#start">Start</a>
      <a href="#angebot">Angebot</a>
      <a href="#anfrage">Anfrage</a>
      <a href="#kontakt">Kontakt</a>
    </nav>
  </header>

  <main>
    <section class="page" id="start">
      <div class="hero">
        <p class="kicker">${esc(client || "Willkommen")}</p>
        <h1>${esc(name)}</h1>
        <p class="lead">${esc(description || "Alles Wichtige auf einen Blick.")}</p>
        <a class="button" href="#anfrage">Jetzt anfragen</a>
      </div>
      <div class="cards">
${cards}
      </div>${news}
    </section>

    <section class="page" id="angebot" hidden>
      <h1>Angebot</h1>
      <p class="lead">Das haben wir aus den Gesprächen mit ${esc(client || "dem Kunden")} mitgenommen.</p>
      <ul class="points">
${points}
      </ul>
    </section>

    <section class="page" id="anfrage" hidden>
      <h1>Anfrage</h1>
      <form id="request-form" novalidate>
        <label>Name<input name="name" autocomplete="name" required></label>
        <label>E-Mail<input name="email" type="email" autocomplete="email" required></label>
        <label>Datum<input name="date" type="date" required></label>
        <label>Personen<input name="people" type="number" min="1" max="20" value="2" required></label>
        <label class="wide">Nachricht<textarea name="message" rows="3"></textarea></label>
        <p class="form-note" id="form-note">${stage === "frontend" ? "Die Formularlogik folgt im nächsten Schritt." : ""}</p>
        <button class="button" type="submit">Anfrage senden</button>
      </form>
      <div id="requests" class="requests"></div>
    </section>

    <section class="page" id="kontakt" hidden>
      <h1>Kontakt</h1>
      <p class="lead">${esc(client || name)}</p>
      <p>Schreib uns über das <a href="#anfrage">Anfrageformular</a>. Wir melden uns innerhalb von 24 Stunden.</p>
    </section>
  </main>

  <footer class="foot">© <span id="year"></span> ${esc(client || name)} · Vorschau, Version ${input.iteration}</footer>
</body>
</html>`;
}

function stylesCss(input: TurnInput): string {
  return `:root { --accent: ${accent(input)}; --ink: #1d1d1b; --muted: #6b6b66; --line: #e4e4e0; --soft: #f6f4ef; }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: #fff; line-height: 1.5; }
a { color: var(--accent); }
.top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 32px; border-bottom: 1px solid var(--line); }
.brand { font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; text-decoration: none; color: var(--ink); }
nav { display: flex; gap: 6px; }
nav a { padding: 8px 12px; border-radius: 999px; text-decoration: none; color: var(--muted); }
nav a[aria-current="page"] { background: var(--soft); color: var(--ink); font-weight: 600; }
main { max-width: 880px; margin: 0 auto; padding: 40px 24px 64px; }
h1 { margin: 0 0 12px; font-size: 40px; line-height: 1.1; }
.kicker { margin: 0 0 8px; color: var(--accent); font-size: 13px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
.lead { margin: 0 0 24px; color: var(--muted); font-size: 18px; }
.hero { padding: 40px; border-radius: 20px; background: var(--soft); }
.button { display: inline-block; padding: 12px 20px; border: 0; border-radius: 999px; background: var(--accent); color: #fff; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-top: 24px; }
.card { padding: 20px; border: 1px solid var(--line); border-radius: 14px; }
.card p { margin: 6px 0 0; }
.card__no { color: var(--accent); font-weight: 700; }
.news { margin-top: 24px; padding: 20px 24px; border-left: 4px solid var(--accent); background: var(--soft); border-radius: 0 14px 14px 0; }
.news h2 { margin: 0 0 8px; font-size: 16px; }
.news ul, .points { margin: 0; padding-left: 20px; }
.points li { margin-bottom: 8px; }
form { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }
label.wide, .form-note, form .button { grid-column: 1 / -1; }
form .button { justify-self: start; }
input, textarea { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; font: inherit; }
input:focus, textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
.form-note { margin: 0; min-height: 22px; color: var(--muted); }
.form-note.error { color: #b42318; }
.form-note.ok { color: #1f7a4d; font-weight: 600; }
.requests { margin-top: 28px; display: grid; gap: 10px; }
.request { padding: 12px 16px; border: 1px solid var(--line); border-radius: 12px; }
.foot { padding: 20px 32px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
@media (max-width: 600px) { form { grid-template-columns: 1fr; } h1 { font-size: 30px; } .hero { padding: 24px; } }
`;
}

const NAV_JS = `// Navigation: one page per hash, so the site works as plain files.
var pages = Array.prototype.slice.call(document.querySelectorAll(".page"));
var links = Array.prototype.slice.call(document.querySelectorAll("nav a"));

function show() {
  var id = (location.hash || "#start").slice(1);
  if (!document.getElementById(id)) id = "start";
  pages.forEach(function (p) { p.hidden = p.id !== id; });
  links.forEach(function (a) {
    if (a.getAttribute("href") === "#" + id) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", show);
show();
document.getElementById("year").textContent = new Date().getFullYear();
`;

const FORM_JS = `
// Request form: validation in the browser, requests are kept in this browser only.
var form = document.getElementById("request-form");
var note = document.getElementById("form-note");
var list = document.getElementById("requests");
var KEY = "requests:" + SITE.name;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; }
}

function render() {
  var items = load();
  list.innerHTML = "";
  if (items.length) {
    var h = document.createElement("h2");
    h.textContent = "Deine Anfragen";
    list.appendChild(h);
  }
  items.forEach(function (r) {
    var div = document.createElement("div");
    div.className = "request";
    div.textContent = r.date + " · " + r.people + " Personen · " + r.name;
    list.appendChild(div);
  });
}

function fail(text) { note.className = "form-note error"; note.textContent = text; }

form.addEventListener("submit", function (e) {
  e.preventDefault();
  var d = new FormData(form);
  var name = String(d.get("name") || "").trim();
  var email = String(d.get("email") || "").trim();
  var date = String(d.get("date") || "");
  var people = Number(d.get("people"));
  if (!name) return fail("Bitte einen Namen angeben.");
  if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(email)) return fail("Bitte eine gültige E-Mail-Adresse angeben.");
  if (!date) return fail("Bitte ein Datum wählen.");
  if (!(people >= SITE.minPeople && people <= SITE.maxPeople)) return fail("Personen: " + SITE.minPeople + " bis " + SITE.maxPeople + ".");
  var items = load();
  items.unshift({ name: name, date: date, people: people });
  try { localStorage.setItem(KEY, JSON.stringify(items.slice(0, 5))); } catch (err) { /* private mode */ }
  note.className = "form-note ok";
  note.textContent = "Danke, " + name + "! Deine Anfrage ist eingegangen.";
  form.reset();
  render();
});

render();
`;

function block(kind: string, arg: string, body: string): string {
  return `=== ${kind}${arg ? ` ${arg}` : ""} ===\n${body}\n`;
}

/** One scripted agent turn, in the block format of parse.ts. */
export function scriptedTurn(input: TurnInput): string {
  const first = input.iteration === 1;
  const list = facts(input, 8);
  const fb = input.feedback;

  if (input.role === "pm") {
    if (first) {
      return [
        block("BRAIN", "Anforderungen", list.length ? list.map((f) => `- ${f}`).join("\n") : `- ${input.project.description || "Noch keine Kundennachrichten hochgeladen."}`),
        block("BRAIN", "Seitenstruktur", "- Start: Kernbotschaft und drei Punkte aus den Kundennachrichten\n- Angebot: alle Anforderungen als Liste\n- Anfrage: Formular mit Prüfung der Eingaben\n- Kontakt: Verweis auf das Formular"),
        block("TASK", "frontend", "Grundgerüst mit Navigation und vier Seiten bauen\nStartseite mit Kernbotschaft und Karten gestalten"),
        block("TASK", "backend", "Seitendaten in data.js ablegen\nAnfrageformular prüfen und Anfragen im Browser speichern"),
        block("TASK", "qa", "Navigation, Formular und Texte gegen die Anforderungen prüfen"),
        block("MESSAGE", "frontend", `Ich habe ${input.uploads.length} Dokument(e) ausgewertet. Bitte zuerst das Grundgerüst, die Inhalte stehen im Second Brain.`),
        block("MESSAGE", "backend", "Die Seite bleibt statisch. Daten und Formularlogik bitte komplett im Browser."),
        "=== END ===",
      ].join("");
    }
    return [
      block("BRAIN", `Feedback Runde ${input.iteration - 1}`, fb.map((f) => `- ${f}`).join("\n") || "- Kein Feedback"),
      block("TASK", "frontend", fb.map((f) => `Feedback umsetzen: ${f}`).join("\n") || "Seite überarbeiten"),
      block("TASK", "qa", `Version ${input.iteration} gegen das Feedback prüfen`),
      block("MESSAGE", "frontend", `Das Team hat ${fb.length} Anmerkung(en) bestätigt. Bitte in Version ${input.iteration} umsetzen.`),
      "=== END ===",
    ].join("");
  }

  if (input.role === "frontend") {
    return [
      block("MESSAGE", "backend", first ? "Grundgerüst steht. Das Formular hat die Id request-form, die Hinweiszeile form-note." : "Die Anmerkungen sind eingearbeitet, an der Formularlogik habe ich nichts geändert."),
      block("FILE", "styles.css", stylesCss(input)),
      block("FILE", "index.html", indexHtml(input, first ? "frontend" : "qa")),
      ...(first ? [block("FILE", "app.js", NAV_JS)] : []),
      "=== END ===",
    ].join("");
  }

  if (input.role === "backend") {
    const data = `// Site data, kept apart from the markup.\nvar SITE = ${JSON.stringify({ name: input.project.name, client: input.project.client, minPeople: 1, maxPeople: 20 }, null, 2)};\n`;
    return [
      block("MESSAGE", "qa", "Formularlogik ist drin: Name, E-Mail, Datum und 1 bis 20 Personen werden geprüft. Bitte die Grenzwerte testen."),
      block("FILE", "data.js", data),
      block("FILE", "app.js", NAV_JS + FORM_JS),
      block("FILE", "index.html", indexHtml(input, "backend")),
      "=== END ===",
    ].join("");
  }

  // QA
  return [
    block(
      "REPORT",
      "",
      first
        ? "Geprüft: Navigation über alle vier Seiten, Formular mit leeren Feldern, ungültiger E-Mail, 0 und 21 Personen.\nErgebnis: alle Prüfungen bestanden.\nKorrigiert: fehlende Seitenbeschreibung im Kopf ergänzt."
        : `Geprüft: ${fb.length} Anmerkung(en) aus der Feedback-Runde sind auf der Startseite umgesetzt, Formular unverändert in Ordnung.`,
    ),
    block("MESSAGE", "team", first ? "Die Seite ist bereit für eure Durchsicht. Fragen und Anmerkungen sind jetzt offen." : `Version ${input.iteration} ist bereit für eure Durchsicht.`),
    ...(first ? [block("FILE", "index.html", indexHtml(input, "qa"))] : []),
    "=== END ===",
  ].join("");
}

/** Scripted answer to a question about the built site. */
export function scriptedAnswer(question: string, pages: string[]): string {
  return `Die Seite besteht aus ${pages.length} Datei(en): ${pages.join(", ")}. Sie ist rein statisch, Formulare werden im Browser geprüft und nichts wird verschickt. Zu „${question.slice(0, 80)}“: Wenn daran etwas anders sein soll, tragt es als Anmerkung ein und bestätigt gemeinsam, dann setze ich es in der nächsten Iteration um.`;
}
