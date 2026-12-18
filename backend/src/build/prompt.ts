// Prompt building for real model turns. Every prompt carries the whole knowledge base (context,
// decisions, agent notes), capped in size, so all agents read the same source (F01).
import type { BrainFile, BuildAgent, BuildState, BuildTask } from "../../../shared/build";
import type { SiteFile } from "./checks";
import { ROLE_LABEL, type RoleDefinition } from "./roles";

const MAX_BRAIN_CHARS = 60_000;
/** Longest part of one document that goes into a prompt; the store caches documents at this size. */
export const PROMPT_DOC_CHARS = 15_000;
const MAX_SITE_CHARS = 120_000;

const KIND_ORDER: Record<BrainFile["kind"], number> = { context: 0, decision: 1, agent: 2 };
const KIND_LABEL: Record<BrainFile["kind"], string> = { context: "Kontext", decision: "Beschluss", agent: "Notiz eines Agenten" };

/** Context first, then decisions, then agent notes newest first; whatever does not fit is named only. */
export function brainSection(docs: BrainFile[]): string {
  if (docs.length === 0) return "# Wissensbasis (Second Brain)\nNoch leer.";
  const sorted = docs
    .map((d, i) => ({ d, i }))
    .sort((a, b) => KIND_ORDER[a.d.kind] - KIND_ORDER[b.d.kind] || (a.d.kind === "agent" ? b.i - a.i : a.i - b.i))
    .map((x) => x.d);
  let budget = MAX_BRAIN_CHARS;
  const parts: string[] = [];
  const skipped: string[] = [];
  for (const d of sorted) {
    if (budget <= 200) {
      skipped.push(d.title);
      continue;
    }
    const limit = Math.min(PROMPT_DOC_CHARS, budget);
    const body = d.content.length > limit ? `${d.content.slice(0, limit)}\n[gekürzt]` : d.content;
    budget -= body.length;
    parts.push(`## ${d.title} (${KIND_LABEL[d.kind]}, ${d.path})\n${body}`);
  }
  if (skipped.length) parts.push(`Aus Platzgründen weggelassen: ${skipped.join(", ")}`);
  return `# Wissensbasis (Second Brain)\nDie einzige fachliche Quelle. Beschlüsse sind verbindlich.\n\n${parts.join("\n\n")}`;
}

export function siteSection(files: SiteFile[], full = true): string {
  if (files.length === 0) return "# Aktueller Stand der Seite\nEs gibt noch keine Dateien.";
  if (!full) return `# Aktueller Stand der Seite\nDateien: ${files.map((f) => f.path).join(", ")}`;
  let budget = MAX_SITE_CHARS;
  const parts: string[] = [];
  for (const f of files) {
    if (f.content.length > budget) {
      parts.push(`=== FILE ${f.path} ===\n[aus Platzgründen weggelassen, ${f.content.length} Zeichen]`);
      continue;
    }
    budget -= f.content.length;
    parts.push(`=== FILE ${f.path} ===\n${f.content.trimEnd()}`);
  }
  return `# Aktueller Stand der Seite\n${parts.join("\n")}\n=== END ===`;
}

export function projectSection(state: BuildState, iteration: number): string {
  return `# Projekt\nName: ${state.name}\nKunde: ${state.client || "–"}\nBeschreibung: ${state.description || "keine"}\nIteration: ${iteration}`;
}

export function ticketLine(t: BuildTask, state: BuildState): string {
  const agent = state.team.find((a) => a.id === t.agentId);
  const deps = t.dependsOn.map((d) => state.tasks.find((x) => x.id === d)?.key).filter(Boolean);
  return `- ${t.key} [${ROLE_LABEL[t.role]}${agent ? `, ${agent.name}` : ""}, ${t.priority}, ${t.status}] ${t.title}${deps.length ? ` (nach ${deps.join(", ")})` : ""}`;
}

export function ticketDetail(t: BuildTask, state: BuildState): string {
  const deps = t.dependsOn.map((d) => state.tasks.find((x) => x.id === d)?.key).filter(Boolean);
  return `${t.key}: ${t.title}\nRolle: ${ROLE_LABEL[t.role]} · Priorität: ${t.priority}${deps.length ? ` · nach ${deps.join(", ")}` : ""}\n${t.description || "(keine Beschreibung)"}`;
}

export const SITE_RULES = `## Regeln für die Webseite
- Nur statische Dateien: HTML, CSS, JavaScript, SVG, JSON. Kein Server, kein Build-Schritt, keine Frameworks, keine externen Skripte, Schriften oder Bilder.
- Einstieg ist index.html. Alle Verweise sind relative Pfade (styles.css, app.js), niemals mit / am Anfang.
- Dateinamen klein, ohne Leerzeichen, höchstens 30 Dateien. Texte der Seite auf Deutsch, Bezeichner im Code auf Englisch.
- Halte die Seite simpel: eine Seite mit klaren Abschnitten, höchstens drei Dateien (index.html, styles.css, app.js) plus bei Bedarf data.js. Schlichtes, sauberes Layout, wenig CSS, kein Schnickschnack. Nur was das Ticket verlangt.
- Die Seite läuft in einer abgeschotteten Vorschau: localStorage kann fehlen, also immer mit try/catch und Ersatz im Speicher.`;

export const FORMAT_PLAN = `## Antwortformat
Antworte ausschließlich in Blöcken dieses Formats, ohne Text davor oder danach:

=== BRAIN Plan Iteration <n> ===
Kurze Plan-Notiz als Markdown.
=== TICKET T1 ===
Titel: <kurzer Titel>
Rolle: <frontend|backend|qa|pm>
Priorität: <hoch|mittel|niedrig>
Abhängig von: <T-Kürzel, kommagetrennt, oder leer>
Beschreibung:
<was zu tun ist und woran QA erkennt, dass es fertig ist>
=== DECISION ===
Frage: <Rückfrage an die Menschen>
Ticket: <T-Kürzel, optional>
- <Option 1>
- <Option 2>
=== MESSAGE <frontend|backend|qa|team> ===
<kurze Nachricht, 1 bis 3 Sätze>
=== END ===

Höchstens 5 Tickets und 1 Rückfrage, kurze Beschreibungen (2 bis 4 Sätze). Jede Rückfrage hat 2 bis 4 Optionen. Ohne offene Punkte keine DECISION.`;

export const FORMAT_DEV = `## Antwortformat
Antworte ausschließlich in Blöcken dieses Formats, ohne Text davor oder danach:

=== FILE <pfad> ===
<vollständiger Inhalt der Datei, ohne Code-Zaun>
=== BRAIN <Titel> ===
<optional: wichtige technische Entscheidung als kurze Notiz>
=== MESSAGE <pm|frontend|backend|qa|team> ===
<kurze Nachricht, 1 bis 3 Sätze>
=== END ===

Gib jede Datei, die du änderst, vollständig zurück, und nur diese. Höchstens 4 Dateien pro Antwort, so kurz wie möglich.`;

export const FORMAT_PM_TICKET = `## Antwortformat
Antworte ausschließlich in Blöcken dieses Formats, ohne Text davor oder danach:

=== BRAIN <Titel des Dokuments> ===
<das Dokument als Markdown>
=== MESSAGE <team|frontend|backend|qa> ===
<kurze Nachricht>
=== END ===`;

export const FORMAT_QA = `## Antwortformat
Antworte ausschließlich in Blöcken dieses Formats, ohne Text davor oder danach:

=== RESULT <Ticket-Key> <bestanden|fehler> ===
<Testbericht zu diesem Ticket: was geprüft, was gefunden, welche Datei>
=== REPORT ===
<Gesamtbericht als Markdown>
=== MESSAGE <team|frontend|backend|pm> ===
<kurze Nachricht>
=== END ===

Genau ein RESULT pro zu prüfendem Ticket.`;

export function systemPrompt(role: RoleDefinition, agent: BuildAgent, state: BuildState, format: string): string {
  const team = state.team.map((a) => `${a.name} (${ROLE_LABEL[a.role]})`).join(", ");
  const rules = agent.role === "pm" ? "" : `\n\n${SITE_RULES}`;
  return `${role.prompt}

## Team
Du bist ${agent.name}, ${ROLE_LABEL[agent.role]}-Agent. Im Team: ${team}. Gemeinsam baut ihr für einen Kunden eine statische, klickbare Webseite, die Menschen in einer Live-Vorschau prüfen und freigeben.${rules}

${format}`;
}
