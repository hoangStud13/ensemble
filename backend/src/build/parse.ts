import type { BuildRole, TicketPriority } from "../../../shared/build";

/**
 * What one agent turn may contain. Agents answer in plain blocks instead of JSON, because whole
 * HTML and JavaScript files inside JSON strings break easily:
 *
 *   === TICKET T1 ===
 *   Titel: Startseite bauen
 *   Rolle: frontend
 *   Priorität: hoch
 *   Abhängig von: T0
 *   Beschreibung:
 *   Was zu tun ist und woran QA erkennt, dass es fertig ist.
 *   === DECISION ===
 *   Frage: Welche Uhrzeiten sind buchbar?
 *   Ticket: T1
 *   - 17:00–22:00
 *   - 11:30–22:00
 *   === MESSAGE frontend ===
 *   Bitte die Startseite zuerst.
 *   === BRAIN Anforderungen ===
 *   - ...
 *   === FILE index.html ===
 *   <!doctype html> ...
 *   === RESULT T1 bestanden ===
 *   Testbericht zu diesem Ticket.
 *   === REPORT ===
 *   Gesamtbericht.
 *   === END ===
 *
 * A real model produces this, so parsing is tolerant (markdown around headers, code fences,
 * German or English field names) and validation is strict (roles, paths, sizes, counts).
 */
export interface ParsedTicket {
  /** The model's own key for this ticket, used to resolve dependencies and decisions */
  ref: string;
  title: string;
  description: string;
  role: BuildRole;
  priority: TicketPriority;
  dependsOn: string[];
}

export interface ParsedDecision {
  text: string;
  options: string[];
  /** Ticket ref (from TICKET blocks) or ticket key */
  ticket?: string;
}

export interface ParsedResult {
  ticket: string;
  pass: boolean;
  report: string;
}

export interface AgentOutput {
  messages: { to: BuildRole | "team"; text: string }[];
  tickets: ParsedTicket[];
  decisions: ParsedDecision[];
  brain: { title: string; content: string }[];
  files: { path: string; content: string }[];
  results: ParsedResult[];
  report: string | null;
}

const KINDS = new Set(["MESSAGE", "TASK", "TICKET", "DECISION", "QUESTION", "RUECKFRAGE", "BRAIN", "NOTE", "FILE", "RESULT", "REPORT", "END"]);
/**
 * A header line: "=== KIND arg ===", also with markdown decoration ("### === FILE a.html ===",
 * "**=== END ===**"), a colon ("=== FILE: a.html ===") or without the closing marks.
 * Only known kinds count, so a markdown line like "=== Wichtig ===" inside a document stays content.
 */
const HEADER = /^[\s#>*_`]*={3,}\s*([A-Za-zÄÖÜäöü]+)\s*:?\s*(.*?)\s*(?:={2,}\s*)?[\s*_`]*$/;
const ROLES = new Set<string>(["pm", "frontend", "backend", "qa"]);

/** Site files: plain relative paths of a few static types. Everything else is dropped. */
const SITE_PATH = /^[a-z0-9][a-z0-9_./-]{0,79}\.(html|css|js|json|svg|txt)$/;
export const MAX_SITE_FILE_BYTES = 300_000;
export const MAX_SITE_FILES = 30;
export const MAX_FILES_PER_TURN = 12;
export const MAX_TICKETS_PER_PLAN = 12;
export const MAX_DECISIONS_PER_PLAN = 3;
const MAX_BRAIN_PER_TURN = 4;
const MAX_BRAIN_CHARS = 20_000;
const MAX_MESSAGES_PER_TURN = 6;

export function isSitePath(path: string): boolean {
  return SITE_PATH.test(path) && !path.includes("..") && !path.includes("//");
}

const ROLE_ALIASES: Record<string, BuildRole> = {
  pm: "pm",
  projektmanager: "pm",
  projectmanager: "pm",
  planer: "pm",
  frontend: "frontend",
  fe: "frontend",
  backend: "backend",
  be: "backend",
  qa: "qa",
  test: "qa",
  tester: "qa",
};

export function parseRole(arg: string): BuildRole | null {
  const r = arg.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (ROLES.has(r)) return r as BuildRole;
  return ROLE_ALIASES[r] ?? null;
}

export function parsePriority(arg: string): TicketPriority | null {
  const p = arg.trim().toLowerCase();
  if (/^(hoch|high|kritisch|critical|p1|1)\b/.test(p)) return "hoch";
  if (/^(mittel|medium|normal|p2|2)\b/.test(p)) return "mittel";
  if (/^(niedrig|low|gering|p3|3)\b/.test(p)) return "niedrig";
  return null;
}

/** Models like to wrap files or whole answers in a code fence; the fence is not part of the content. */
export function unfence(text: string): string {
  let t = text.replace(/^\s*\n/, "").replace(/\s+$/, "");
  const open = /^```[a-zA-Z0-9_-]*[ \t]*\n/.exec(t);
  if (open) {
    t = t.slice(open[0].length);
    t = t.replace(/\n?```[ \t]*$/, "");
  }
  return t;
}

/** "Rolle: frontend" or "**Rolle**: frontend" or "- role: frontend" → ["rolle", "frontend"] */
function field(line: string): [string, string] | null {
  const m = /^[\s*_-]*([A-Za-zÄÖÜäöüß ]{2,20}?)[*_]*\s*:\s*(.*)$/.exec(line);
  if (!m) return null;
  const name = m[1]!
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/\s+/g, " ")
    .trim();
  return [name, m[2]!.trim()];
}

const TITLE_FIELDS = new Set(["titel", "title", "name", "ticket"]);
const ROLE_FIELDS = new Set(["rolle", "role", "agent", "zustaendig"]);
const PRIO_FIELDS = new Set(["prioritaet", "prio", "priority", "prioritat"]);
const DEPS_FIELDS = new Set(["abhaengig von", "abhaengig", "abhaengigkeiten", "depends on", "dependson", "depends", "nach", "blockiert durch"]);
const DESC_FIELDS = new Set(["beschreibung", "description", "details", "akzeptanzkriterien", "aufgabe"]);
const QUESTION_FIELDS = new Set(["frage", "question", "rueckfrage"]);
const OPTION_FIELDS = new Set(["option", "antwort", "choice"]);

function refList(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((r) => r.replace(/[^A-Za-z0-9_-]/g, ""))
    .filter((r) => r && !/^(keine|none|nichts|-)$/i.test(r));
}

function parseTicket(arg: string, content: string, fallbackRef: string): ParsedTicket | null {
  // The header may carry "T1", "T1 frontend hoch" or "T1 | frontend | hoch".
  const args = arg.split(/[\s|,/]+/).filter(Boolean);
  let ref = "";
  let role: BuildRole | null = null;
  let priority: TicketPriority | null = null;
  for (const a of args) {
    if (!role && parseRole(a)) role = parseRole(a);
    else if (!priority && parsePriority(a)) priority = parsePriority(a);
    else if (!ref && /^[A-Za-z]*-?\d+$/.test(a)) ref = a;
  }
  let title = "";
  let deps: string[] = [];
  const desc: string[] = [];
  let inDesc = false;
  for (const raw of content.split("\n")) {
    // Fields may also follow the description; a title field only counts before it.
    const f = field(raw);
    if (f && TITLE_FIELDS.has(f[0]) && !title && !inDesc) title = f[1];
    else if (f && ROLE_FIELDS.has(f[0]) && parseRole(f[1])) role = parseRole(f[1]);
    else if (f && PRIO_FIELDS.has(f[0]) && parsePriority(f[1])) priority = parsePriority(f[1]);
    else if (f && DEPS_FIELDS.has(f[0])) deps = refList(f[1]);
    else if (f && DESC_FIELDS.has(f[0]) && !inDesc) {
      inDesc = true;
      if (f[1]) desc.push(f[1]);
    } else if (!title && !inDesc && raw.trim()) title = raw.replace(/^[\s#*-]+/, "").replace(/\*+$/, "").trim();
    else desc.push(raw);
  }
  title = title.replace(/\s+/g, " ").trim().slice(0, 140);
  if (!title || !role) return null;
  return {
    ref: ref || fallbackRef,
    title,
    description: desc.join("\n").replace(/^\n+|\s+$/g, "").slice(0, 2000),
    role,
    priority: priority ?? "mittel",
    dependsOn: deps.slice(0, 8),
  };
}

function parseDecision(arg: string, content: string): ParsedDecision | null {
  let text = "";
  let ticket: string | undefined;
  const options: string[] = [];
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const opt = /^(?:[-*•]|\d+[.)]|[A-Da-d][.)])\s+(.+)$/.exec(line);
    const f = field(line);
    if (f && QUESTION_FIELDS.has(f[0])) text = f[1];
    else if (f && f[0] === "ticket") ticket = refList(f[1])[0];
    else if (f && OPTION_FIELDS.has(f[0].replace(/\s*\d+$/, ""))) options.push(f[1]);
    else if (opt) options.push(opt[1]!.replace(/\*+/g, "").trim());
    else if (!text) text = line;
  }
  if (!text && arg) text = arg;
  const clean = [...new Set(options.map((o) => o.replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean))].slice(0, 4);
  text = text.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!text || clean.length < 2) return null;
  return { text, options: clean, ticket };
}

const PASS = /^(ok|okay|pass|passed|bestanden|gruen|grün|erfolgreich|erledigt|fertig|ja)$/i;
const FAIL = /^(fail|failed|fehler|fehlerhaft|nicht|rot|abgelehnt|zurueck|zurück|nein|offen)$/i;

function parseResult(arg: string, content: string): ParsedResult | null {
  const args = arg.split(/[\s|,:]+/).filter(Boolean);
  const ticket = args.find((a) => /^[A-Za-z]*-?\d+$/.test(a));
  if (!ticket) return null;
  const words = args.filter((a) => a !== ticket);
  let pass = true;
  // "nicht bestanden" must count as a failure, so a failure word anywhere wins.
  if (words.some((w) => FAIL.test(w))) pass = false;
  else if (words.some((w) => PASS.test(w))) pass = true;
  else if (/\b(nicht bestanden|fehlgeschlagen|failed)\b/i.test(content.slice(0, 200))) pass = false;
  return { ticket, pass, report: content.slice(0, 4000) || (pass ? "Bestanden." : "Nicht bestanden.") };
}

export function parseAgentOutput(text: string): AgentOutput {
  const out: AgentOutput = { messages: [], tickets: [], decisions: [], brain: [], files: [], results: [], report: null };
  let kind: string | null = null;
  let arg = "";
  let body: string[] = [];

  const flush = () => {
    if (!kind) return;
    const content = body.join("\n").replace(/^\n+|\s+$/g, "");
    if (kind === "MESSAGE" && content) {
      out.messages.push({ to: parseRole(arg) ?? "team", text: unfence(content).slice(0, 600) });
    } else if (kind === "TICKET" && content) {
      const t = parseTicket(arg, content, `#${out.tickets.length + 1}`);
      if (t) out.tickets.push(t);
    } else if (kind === "TASK") {
      // Old format: one task per line under a role header. Still accepted as tickets.
      const r = parseRole(arg);
      if (r)
        for (const line of content.split("\n")) {
          const title = line.replace(/^[-*\d.)\s]+/, "").trim();
          if (title) out.tickets.push({ ref: `#${out.tickets.length + 1}`, title: title.slice(0, 140), description: "", role: r, priority: "mittel", dependsOn: [] });
        }
    } else if ((kind === "DECISION" || kind === "QUESTION" || kind === "RUECKFRAGE") && content) {
      const d = parseDecision(arg, content);
      if (d) out.decisions.push(d);
    } else if ((kind === "BRAIN" || kind === "NOTE") && content) {
      const title = arg.replace(/[*_`#]/g, "").trim().slice(0, 80) || "Notiz";
      out.brain.push({ title, content: unfence(content).slice(0, MAX_BRAIN_CHARS) });
    } else if (kind === "FILE") {
      const path = arg.replace(/[`'"*]/g, "").trim().replace(/^\.?\//, "").toLowerCase();
      const file = unfence(content);
      if (isSitePath(path) && file.trim() && Buffer.byteLength(file) <= MAX_SITE_FILE_BYTES) {
        out.files = [...out.files.filter((f) => f.path !== path), { path, content: file + "\n" }];
      }
    } else if (kind === "RESULT" && (content || arg)) {
      const r = parseResult(arg, content);
      if (r) out.results.push(r);
    } else if (kind === "REPORT" && content) {
      out.report = unfence(content).slice(0, 8000);
    }
  };

  for (const line of text.split(/\r?\n/)) {
    const m = HEADER.exec(line);
    const k = m?.[1]?.toUpperCase().replace(/Ü/g, "UE") ?? "";
    if (m && KINDS.has(k)) {
      flush();
      kind = k === "END" ? null : k;
      arg = m[2] ?? "";
      body = [];
    } else if (kind) {
      body.push(line);
    }
  }
  flush();
  out.files = out.files.slice(0, MAX_FILES_PER_TURN);
  out.tickets = out.tickets.slice(0, MAX_TICKETS_PER_PLAN);
  out.decisions = out.decisions.slice(0, MAX_DECISIONS_PER_PLAN);
  out.brain = out.brain.slice(0, MAX_BRAIN_PER_TURN);
  out.messages = out.messages.slice(0, MAX_MESSAGES_PER_TURN);
  return out;
}
