// Mock of the PM agent's planning: suggests a team and tickets from the project information.
// Will be replaced by a real Grok call in the backend.
import { translate } from "./i18n";
import { ROLES } from "./roles";
import type { Agent, Role, Ticket } from "./types";

export const uid = () => Math.random().toString(36).slice(2, 10);

const FRONTEND_WORDS = ["ui", "oberfläche", "website", "seite", "widget", "design", "app", "formular", "mobil"];
const BACKEND_WORDS = ["api", "daten", "datenbank", "schnittstelle", "server", "login", "zahlung", "admin", "import"];

function score(text: string, words: string[]): number {
  const t = text.toLowerCase();
  return words.filter((w) => t.includes(w)).length;
}

/** Standard team is PM, Frontend, Backend, QA. Bigger projects get a second developer per side. */
export function suggestTeam(info: string): Record<Role, number> {
  const fe = score(info, FRONTEND_WORDS);
  const be = score(info, BACKEND_WORDS);
  return {
    pm: 1,
    frontend: fe >= 4 ? 2 : 1,
    backend: be >= 4 ? 2 : 1,
    qa: fe + be >= 8 ? 2 : 1,
  };
}

/** Default first names per role; the team can rename agents later. */
const NAMES: Record<Role, string[]> = {
  pm: ["Paula", "Pia", "Paul"],
  frontend: ["Felix", "Frida", "Finn"],
  backend: ["Bruno", "Berta", "Ben"],
  qa: ["Quinn", "Quirin", "Kira"],
};

/** One new agent; `index` picks the default name (0 = first of that role). */
export function newAgent(role: Role, index: number): Agent {
  return {
    id: uid(),
    role,
    name: NAMES[role][index] ?? `${translate(ROLES[role].label)} ${index + 1}`,
    status: "idle",
    files: [],
    avatar: Math.floor(Math.random() * 1e6),
  };
}

export function buildAgents(counts: Record<Role, number>): Agent[] {
  return (Object.keys(counts) as Role[]).flatMap((role) => Array.from({ length: counts[role] }, (_, i) => newAgent(role, i)));
}

type Draft = Pick<Ticket, "title" | "description" | "role" | "priority">;

const BASE_PLAN: Draft[] = [
  { title: "Anforderungen aus dem Second Brain zusammenfassen", description: "Ziele, Regeln und offene Fragen als Markdown festhalten.", role: "pm", priority: "hoch" },
  { title: "Datenmodell und Schnittstellen festlegen", description: "Entitäten, Endpunkte und Validierung beschreiben.", role: "backend", priority: "hoch" },
  { title: "Grundlayout der Oberfläche umsetzen", description: "Seitenstruktur, Navigation und Logo nach Kickoff.", role: "frontend", priority: "mittel" },
  { title: "Kernlogik implementieren", description: "Fachregeln aus dem Second Brain in Code umsetzen.", role: "backend", priority: "hoch" },
  { title: "Hauptformular mit Validierung bauen", description: "Eingaben prüfen und Fehlermeldungen auf Deutsch anzeigen.", role: "frontend", priority: "hoch" },
  { title: "Testfälle für Grenzwerte schreiben", description: "Abnahmekriterien als automatisierte Tests.", role: "qa", priority: "mittel" },
  { title: "Abnahme vorbereiten", description: "Vorschau, Diff und Testbericht für die Freigabe bündeln.", role: "qa", priority: "niedrig" },
];

/** The PM agent splits the project into tickets; each depends on the previous one of the same role. */
export function planTickets(projectName: string, startKey = 1): Ticket[] {
  const prefix = projectName.replace(/[^A-Za-zÄÖÜäöü]/g, "").slice(0, 3).toUpperCase() || "ENS";
  const lastByRole: Partial<Record<Role, string>> = {};
  return BASE_PLAN.map((d, i) => {
    const id = uid();
    const dep = lastByRole[d.role];
    lastByRole[d.role] = id;
    return { ...d, title: translate(d.title), description: translate(d.description), id, key: `${prefix}-${startKey + i}`, status: "backlog", createdBy: "pm", dependsOn: dep ? [dep] : [] };
  });
}
