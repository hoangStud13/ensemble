// Demo project "Bistro Wien" (project.md §5). The project knowledge itself lives in the markdown files.
import { buildAgents, planTickets, uid } from "../lib/plan";
import type { Project } from "../lib/types";

// Every markdown file in bistro-wien/ becomes a note; its title is the first "# " heading.
const NOTES = import.meta.glob<string>("./bistro-wien/*.md", { query: "?raw", import: "default", eager: true });

/** Which connector or upload each note came from (the rest counts as project notes). */
const SOURCE_OF: Record<string, string> = {
  "buchungsregel.md": "s1",
  "bistro-wien.md": "s1",
  "frau-huber.md": "s1",
  "meeting-kickoff.md": "s2",
  "online-reservierung.md": "s2",
  "go-live.md": "s2",
  "angebot.md": "s3",
};

export function demoProject(): Project {
  const now = Date.now();
  const agents = buildAgents({ pm: 1, frontend: 1, backend: 1, qa: 1 });
  const [pm, fe, be, qa] = agents;
  const tickets = planTickets("Bistro Wien");

  tickets[0].status = "done";
  tickets[0].assignee = { kind: "agent", id: pm.id };
  tickets[1].status = "done";
  tickets[1].assignee = { kind: "agent", id: be.id };
  tickets[3].title = "Buchungsregel nach Gästezahl umsetzen";
  tickets[3].status = "doing";
  tickets[3].assignee = { kind: "agent", id: be.id };
  tickets[4].title = "Reservierungs-Widget mit Gästeauswahl";
  tickets[4].status = "doing";
  tickets[4].assignee = { kind: "agent", id: fe.id };
  tickets[5].title = "Tests für Grenzwerte 6/7 und 12/13";
  tickets[5].status = "qa";
  tickets[5].assignee = { kind: "agent", id: qa.id };

  be.status = "waiting";
  be.ticketId = tickets[3].id;
  be.step = "Wartet auf Rückfrage zur Gruppengröße";
  be.files = ["src/booking/rule.ts", "src/booking/rule.test.ts"];
  fe.status = "working";
  fe.ticketId = tickets[4].id;
  fe.step = "Baut Gästeauswahl (Stepper 1–20)";
  fe.files = ["src/widget/BookingForm.tsx"];
  qa.status = "working";
  qa.ticketId = tickets[5].id;
  qa.step = "Schreibt Grenzwerttests";
  qa.files = ["tests/booking.spec.ts"];

  return {
    id: "bistro-wien",
    name: "Bistro Wien",
    client: "Bistro Wien · Frau Huber",
    description: "Online-Reservierung für die Website des Bistros. Buchungsregel nach Gästezahl, Admin-Ansicht für Anfragen.",
    createdAt: now - 1000 * 60 * 60 * 3,
    sources: [
      { id: "s1", kind: "mcp", connector: "gmail", name: "Gmail · huber@bistro-wien.at", docs: 3 },
      { id: "s2", kind: "mcp", connector: "drive", name: "Drive · Kickoff-Notizen", docs: 3 },
      { id: "s3", kind: "upload", name: "angebot.md", docs: 1 },
    ],
    brain: Object.entries(NOTES).map(([path, content]) => {
      const file = path.split("/").pop()!;
      return {
        id: uid(),
        title: /^# (.+)$/m.exec(content)?.[1]?.trim() ?? file.replace(/\.md$/, ""),
        path: file,
        content,
        sourceId: SOURCE_OF[file],
      };
    }),
    agents,
    members: [],
    tickets,
    questions: [
      {
        id: uid(),
        ticketId: tickets[3].id,
        agentId: be.id,
        text: "Gilt „ab 13 Gäste Telefonnummer anzeigen“ auch, wenn Kinder mitgezählt werden?",
        options: ["Ja, alle Gäste zählen", "Nein, nur Erwachsene zählen", "Kinder separat abfragen"],
      },
    ],
    log: [
      { id: uid(), at: now - 1000 * 60 * 90, who: pm.name, text: `${pm.name} hat 7 Tickets aus dem Second Brain geplant`, kind: "agent" },
      { id: uid(), at: now - 1000 * 60 * 60, who: pm.name, text: `${pm.name} → ${be.name}: ${tickets[1].key} zugewiesen`, kind: "agent", from: pm.id, to: be.id },
      { id: uid(), at: now - 1000 * 60 * 40, who: be.name, text: `${be.name} → ${qa.name}: ${tickets[1].key} übergeben`, kind: "agent", from: be.id, to: qa.id },
      { id: uid(), at: now - 1000 * 60 * 20, who: pm.name, text: `${pm.name} → ${fe.name}: ${tickets[4].key} zugewiesen`, kind: "agent", from: pm.id, to: fe.id },
    ],
    customer: [
      {
        id: uid(),
        from: "Frau Huber",
        at: now - 1000 * 60 * 25,
        text: "Können Gäste bei der Reservierung auch gleich ein Menü vorbestellen? Wäre super für Weihnachtsfeiern.",
        draft:
          "Liebe Frau Huber,\n\ndanke für die Idee! Eine Menü-Vorbestellung ist im aktuellen Angebot nicht enthalten. Wir schätzen den Aufwand auf 2 PT (1.800 € netto) und können sie nach dem Go-live umsetzen.\n\nViele Grüße\nIhr Ensemble-Team",
        impact: "Nicht im Angebot v1 · +2 PT · +1.800 € · betrifft Widget und Admin-Ansicht",
      },
    ],
  };
}

/** Older browser snapshots only contain three plain Markdown files. Keep all user edits. */
export function upgradeDemo(p: Project): Project {
  if (p.id !== "bistro-wien") return p;
  const previous = new Set(p.brain.map(d => d.title));
  if (!["Buchungsregel", "Kickoff-Meeting", "Angebot v1"].every(t => previous.has(t))) return p;
  const seed = demoProject().brain;
  const additions = seed.filter(d => !previous.has(d.title));
  const existing = p.brain.map(d => {
    const next = seed.find(n => n.title === d.title && n.sourceId === d.sourceId);
    if (!next || next.content === d.content || d.original !== undefined) return d;
    // Only enrich exact copies of the previous demo templates. Never replace edited notes.
    const normalize = (text: string) => text.replace(/\r/g, "").trim();
    const previousTemplate = normalize(next.content).replace(/^(description|beauftragt): .*\n/gm, "");
    return normalize(d.content) === previousTemplate ? { ...d, content: next.content } : d;
  });
  if (!additions.length && existing.every((d, i) => d === p.brain[i])) return p;
  const brain = [...existing, ...additions];
  return { ...p, brain, sources: p.sources.map(s => ({ ...s, docs: brain.filter(d => d.sourceId === s.id).length })) };
}
