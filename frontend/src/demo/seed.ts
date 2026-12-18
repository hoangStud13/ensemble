// Demo project "Bistro Wien" (project.md §5). The project knowledge itself lives in the markdown files.
import buchungsregel from "./bistro-wien/buchungsregel.md?raw";
import angebot from "./bistro-wien/angebot.md?raw";
import kickoff from "./bistro-wien/meeting-kickoff.md?raw";
import { buildAgents, planTickets, uid } from "../lib/plan";
import type { Project } from "../lib/types";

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
      { id: "s1", kind: "mcp", connector: "gmail", name: "Gmail · huber@bistro-wien.at", docs: 4 },
      { id: "s2", kind: "mcp", connector: "drive", name: "Drive · Kickoff-Notizen", docs: 1 },
      { id: "s3", kind: "upload", name: "angebot.md", docs: 1 },
    ],
    brain: [
      { id: uid(), title: "Buchungsregel", content: buchungsregel, sourceId: "s1" },
      { id: uid(), title: "Angebot v1", content: angebot, sourceId: "s3" },
      { id: uid(), title: "Kickoff-Meeting", content: kickoff, sourceId: "s2" },
    ],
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
      { id: uid(), at: now - 1000 * 60 * 90, who: "PM-Agent", text: "Hat 7 Tickets aus dem Second Brain geplant", kind: "agent" },
      { id: uid(), at: now - 1000 * 60 * 40, who: "Backend-Agent", text: "Datenmodell fertig, an QA übergeben", kind: "agent" },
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
