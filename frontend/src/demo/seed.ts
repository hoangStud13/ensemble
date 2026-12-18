// Demo project "Bistro Wien" (project.md §5): created as a real project on the server.
// The project knowledge lives in the markdown files in bistro-wien/ and goes in as context documents.
import type { ContextDoc, ProjectCreate } from "../../../shared/api";
import type { LocalProject } from "../lib/store";
import { demoMessages } from "./customer";

const NOTES = import.meta.glob<string>("./bistro-wien/*.md", { query: "?raw", import: "default", eager: true });

/** The customer fixture for the "Kunde" tab, not project knowledge; it would only bloat every prompt. */
const SKIP = new Set(["kundenprofil.md"]);

/** Which (mocked) connector or upload each note came from, sent along as ContextDoc.source; the rest counts as typed text. */
const SOURCE_OF: Record<string, string> = {
  "buchungsregel.md": "Gmail",
  "bistro-wien.md": "Gmail",
  "frau-huber.md": "Gmail",
  "meeting-kickoff.md": "Google Drive",
  "online-reservierung.md": "Google Drive",
  "go-live.md": "Google Drive",
  "angebot.md": "Upload",
};

export function titleOf(content: string, fallback: string): string {
  return /^# (.+)$/m.exec(content)?.[1]?.trim() ?? fallback;
}

function notes(): { file: string; title: string; content: string; source: string }[] {
  return Object.entries(NOTES)
    .map(([path, content]) => {
      const file = path.split("/").pop()!;
      return { file, title: titleOf(content, file.replace(/\.md$/, "")), content, source: SOURCE_OF[file] ?? "Text" };
    })
    .filter((n) => !SKIP.has(n.file));
}

/** What the demo sends to POST /api/projects; the standard team plans and builds it. */
export function demoProjectInput(): ProjectCreate {
  const context: ContextDoc[] = notes().map((n) => ({ title: n.title, content: n.content, source: n.source }));
  return {
    name: "Bistro Wien",
    client: "Bistro Wien · Frau Huber",
    description: [
      "Baut die Website für das Bistro Wien mit Online-Reservierung.",
      "Gäste wählen Datum, Uhrzeit und Anzahl der Gäste. Es gilt die Buchungsregel aus dem Projektwissen:",
      "1–6 Gäste buchen direkt, 7–12 Gäste senden eine Anfrage, ab 13 Gästen wird die Telefonnummer angezeigt.",
      "Die Grenzwerte 6/7 und 12/13 müssen geprüft werden.",
      "Dazu eine einfache Admin-Ansicht, in der das Bistro offene Anfragen sieht.",
    ].join(" "),
    context,
    team: [],
  };
}

/** Browser-only part of the demo: customer messages for the "Kunde" tab. */
export function demoLocal(): LocalProject {
  return {
    demo: true,
    customer: demoMessages(),
  };
}
