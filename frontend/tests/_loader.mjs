// Shared Vite SSR loader for the frontend tests.
import { after } from "node:test";
import { createServer } from "vite";

// Minimal browser globals: lib modules read them at import time.
globalThis.location ??= { protocol: "http:", host: "localhost", search: "", origin: "http://localhost", href: "http://localhost/", hash: "", pathname: "/" };
const mem = new Map();
globalThis.localStorage ??= { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };

export const server = await createServer({
  configFile: false, appType: "custom", server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  esbuild: { jsx: "automatic" },
});
after(() => server.close());
export const load = name => server.ssrLoadModule("/src/" + name);

/** A BuildState as the server delivers it: every ticket status, agent state, decision and event kind. */
export function buildState() {
  const at = Date.UTC(2026, 0, 5, 10, 0, 0);
  const tasks = ["backlog", "doing", "qa", "review", "done"].map((status, i) => ({
    id: "t" + i, key: "BIS-" + (i + 1), title: "Ticket " + status, description: "d" + i,
    role: ["pm", "frontend", "backend", "qa", "frontend"][i], priority: ["hoch", "mittel", "niedrig", "hoch", "mittel"][i],
    status, agentId: i === 0 ? undefined : "a" + Math.min(i, 3), createdBy: i === 0 ? "pm" : "user",
    dependsOn: i === 0 ? [] : ["t" + (i - 1)], report: status === "qa" ? "Alle Tests grün" : undefined, iteration: 1,
  }));
  const kinds = ["message", "task", "file", "system", "feedback", "confirm", "decision", "approval"];
  return {
    projectId: "p1", name: "Bistro Wien", client: "Frau Huber", description: "Reservierung", createdAt: at,
    phase: "building", iteration: 1,
    members: [
      { id: "u1", name: "Anna", role: "owner", joinedAt: at, avatar: 2 },
      { id: "u2", name: "Ben", role: "member", joinedAt: at },
    ],
    team: [
      { id: "a0", role: "pm", name: "Pia", status: "done", files: [] },
      { id: "a1", role: "frontend", name: "Finn", status: "working", step: "Baut Formular", ticketId: "t1", files: ["index.html"] },
      { id: "a2", role: "backend", name: "Bea", status: "waiting", ticketId: "t2", files: [] },
      { id: "a3", role: "qa", name: "Quinn", status: "idle", files: [] },
    ],
    uploads: [],
    brain: [
      { path: "context/buchungsregel.md", title: "Buchungsregel", kind: "context", source: "Gmail", updatedAt: at },
      { path: "agent/notes.md", title: "Notizen", kind: "agent" },
      { path: "decisions/d1.md", title: "Entscheidung: Ab 13", kind: "decision" },
    ],
    tasks,
    decisions: [
      { id: "d1", agentId: "a2", ticketId: "t2", text: "Ab 13?", options: ["Telefon", "Anfrage"], answer: { option: "Telefon", by: "Ben", at: at + 5000 } },
      { id: "d2", agentId: "a1", text: "Farbe?", options: ["Rot", "Grün"] },
    ],
    events: kinds.map((kind, i) => ({
      id: "e" + i, at: at + i, kind, from: i === 0 ? "a1" : i === 1 ? "a0" : i === 4 || i === 7 ? "Anna" : "system",
      to: i === 0 ? "a3" : i === 1 ? "team" : undefined, ticketId: i === 1 ? "t1" : undefined, text: "Ereignis " + kind,
    })),
    site: null, feedback: [], questions: [], confirmed: ["u2"], present: ["u1"], ai: "scripted", aiLabel: "Demo-Lauf",
  };
}

export const brainFiles = state => state.brain.map(b => ({
  ...b,
  content: b.kind === "decision"
    ? "**Frage:** Ab 13?\n**Antwort:** Telefon\n**Entschieden von:** Ben am 10:00\n\nZur Auswahl standen: Telefon · Anfrage"
    : b.title === "Buchungsregel"
      ? "---\ntype: regel\ngilt_für: \"[[Notizen]]\"\n---\n# Buchungsregel\n\n| Gäste | Verhalten |\n|---|---|\n| 1–6 | Direkt buchen |\n| 7–12 | Anfrage senden |\n| ab 13 | Telefonnummer anzeigen |\n"
      : "# Notizen\n\nFrei.",
}));
