import type { BuildAgent, BuildRole, BuildState, BuildTask } from "../../../shared/build";
import { describeAiError, type AiClient } from "./ai";
import { parseAgentOutput, type AgentOutput } from "./parse";
import { scriptedAnswer, scriptedTurn, type TurnInput } from "./scripted";
import { uid, type ProjectStore } from "./store";

const ROLE_LABEL: Record<BuildRole, string> = { pm: "PM", frontend: "Frontend", backend: "Backend", qa: "QA" };
/** Every run goes through the roles in this order; a role without an agent is skipped. */
const ORDER: BuildRole[] = ["pm", "frontend", "backend", "qa"];
const STEP: Record<BuildRole, string> = {
  pm: "Liest die Unterlagen und plant die Aufgaben",
  frontend: "Baut Seiten, Navigation und Gestaltung",
  backend: "Baut Daten und Logik im Browser",
  qa: "Prüft die Seite gegen die Anforderungen",
};

/** Upper bound of upload text handed to a model in one turn. */
const MAX_CONTEXT_CHARS = 60_000;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const FORMAT = `Antworte ausschließlich in Blöcken dieses Formats, ohne Text davor oder danach:

=== MESSAGE <pm|frontend|backend|qa|team> ===
Kurze Nachricht an diese Rolle (1 bis 3 Sätze).
=== TASK <frontend|backend|qa> ===
Eine Aufgabe pro Zeile.
=== BRAIN <Titel> ===
Notiz für die Wissensbasis als Markdown.
=== FILE <pfad> ===
Vollständiger Inhalt der Datei.
=== REPORT ===
Testbericht.
=== END ===

Regeln für die Webseite:
- Nur statische Dateien: HTML, CSS, JavaScript, SVG, JSON. Kein Server, kein Build-Schritt, keine Frameworks, keine externen Skripte, Schriften oder Bilder.
- Einstieg ist index.html. Alle Verweise sind relative Pfade (styles.css, app.js), niemals mit / am Anfang.
- Die Seite ist klickbar wie eine kleine Anwendung: Navigation zwischen mehreren Seiten oder Ansichten (über den Hash oder mehrere HTML-Dateien), Formulare mit Prüfung der Eingaben und einer sichtbaren Bestätigung. Nichts wird verschickt; Daten bleiben im Browser.
- Texte der Seite auf Deutsch, Bezeichner im Code auf Englisch.
- Gib jede Datei, die du änderst, immer vollständig zurück. Dateinamen klein, ohne Leerzeichen.`;

const ROLE_BRIEF: Record<BuildRole, string> = {
  pm: `Du planst. Lies die Unterlagen des Kunden und halte das Wichtige in 2 bis 4 BRAIN-Notizen fest (Anforderungen, Regeln und Beschlüsse, Seitenstruktur, offene Punkte). Zerlege die Arbeit in 5 bis 8 TASK-Zeilen für frontend, backend und qa. Schreibe je eine MESSAGE an frontend und backend mit dem, was zuerst wichtig ist. Du schreibst keine FILE-Blöcke.
In einer Folge-Iteration liegt bestätigtes Feedback des Teams vor: halte es als BRAIN-Notiz fest und mache daraus konkrete TASK-Zeilen.`,
  frontend: `Du baust die Oberfläche: index.html, styles.css und app.js mit funktionierender Navigation. Die Seite soll schon nach deinem Schritt vollständig aussehen und klickbar sein. Halte dich an die Anforderungen aus der Wissensbasis. Schreibe eine MESSAGE an backend mit den Ids und Stellen, an denen Logik fehlt.
In einer Folge-Iteration setzt du das Feedback um und gibst nur die geänderten Dateien zurück.`,
  backend: `Die Seite ist statisch, deshalb bedeutet Backend hier: Daten und Fachlogik im Browser. Lege Inhalte und Regeln in data.js ab und ergänze app.js um die Logik (Formulare prüfen, Fachregeln aus der Wissensbasis, Speichern im localStorage). Binde neue Dateien in index.html ein und gib jede geänderte Datei vollständig zurück. Schreibe eine MESSAGE an qa mit dem, was geprüft werden soll.`,
  qa: `Du prüfst die Seite gegen die Anforderungen und, falls vorhanden, gegen das Feedback: Navigation, Formulare mit Grenzwerten, fehlende Verweise, Texte. Schreibe einen REPORT (was geprüft wurde, Ergebnis, was du korrigiert hast). Fehler behebst du selbst und gibst die betroffenen Dateien vollständig als FILE zurück. Schreibe am Ende eine MESSAGE an team, dass die Seite bereit zur Durchsicht ist.`,
};

function slug(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return s || "notiz";
}

/** Runs the agents for a project: one build per call, one project at a time. */
export class BuildRunner {
  private readonly running = new Set<string>();

  constructor(
    private readonly store: ProjectStore,
    private readonly ai: AiClient | null,
  ) {}

  get mode(): "live" | "scripted" {
    return this.ai ? "live" : "scripted";
  }

  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  /** Starts the next iteration in the background. Returns false when one is already running. */
  start(id: string): boolean {
    if (this.running.has(id)) return false;
    this.running.add(id);
    void this.run(id)
      .catch((err) => this.fail(id, err))
      .finally(() => this.running.delete(id));
    return true;
  }

  private fail(id: string, err: unknown): void {
    const text = describeAiError(err);
    console.error(`[${id}] build failed:`, text);
    try {
      this.store.mutate(id, (s) => ({
        ...s,
        phase: s.site ? "review" : "setup",
        error: text,
        team: s.team.map((a) => ({ ...a, status: "idle" as const, step: undefined })),
        tasks: s.tasks.map((t) => (t.status === "doing" ? { ...t, status: "todo" as const } : t)),
        events: [...s.events, { id: uid(), at: Date.now(), kind: "system" as const, from: "system", text: `Lauf abgebrochen: ${text}` }],
      }));
    } catch {
      // project is gone
    }
  }

  private async run(id: string): Promise<void> {
    const { store } = this;
    const before = await store.get(id);
    if (!before) throw new Error("Projekt nicht gefunden.");
    const iteration = before.iteration + 1;
    /** Feedback the team confirmed in the round before this iteration. */
    const feedback = before.feedback.filter((f) => f.iteration === before.iteration).map((f) => f.text);

    store.mutate(id, (s) => ({
      ...s,
      phase: "building",
      iteration,
      confirmed: [],
      error: undefined,
      team: s.team.map((a) => ({ ...a, status: "idle" as const, step: undefined })),
      events: [
        ...s.events,
        {
          id: uid(),
          at: Date.now(),
          kind: "system" as const,
          from: "system",
          text: iteration === 1 ? "Das Team startet den ersten Lauf." : `Iteration ${iteration} startet mit ${feedback.length} bestätigten Anmerkung(en).`,
        },
      ],
    }));

    const pace = this.ai ? 450 : 750;

    for (const role of ORDER) {
      const state = store.peek(id);
      const agent = state.team.find((a) => a.role === role);
      if (!agent) continue;
      // In a feedback round the backend only joins when the planner gave it something to do.
      if (iteration > 1 && role === "backend" && !state.tasks.some((t) => t.iteration === iteration && t.role === "backend")) continue;

      store.mutate(id, (s) => ({
        ...s,
        team: s.team.map((a) => (a.id === agent.id ? { ...a, status: "working" as const, step: STEP[role] } : a)),
        tasks: s.tasks.map((t) => (t.iteration === iteration && t.agentId === agent.id && t.status === "todo" ? { ...t, status: "doing" as const } : t)),
      }));

      const text = await this.turn(id, state, agent, iteration, feedback);
      const out = parseAgentOutput(text);
      await this.apply(id, agent, iteration, out, pace);

      store.mutate(id, (s) => ({
        ...s,
        team: s.team.map((a) => (a.id === agent.id ? { ...a, status: "done" as const, step: undefined } : a)),
        tasks: s.tasks.map((t) => (t.iteration === iteration && t.agentId === agent.id ? { ...t, status: "done" as const } : t)),
        events: [...s.events, { id: uid(), at: Date.now(), kind: "task" as const, from: agent.id, text: `${agent.name} ist mit seinem Schritt fertig.` }],
      }));
      await sleep(pace);
    }

    const after = store.peek(id);
    if (!after.site) throw new Error("Die Agenten haben keine Seite geliefert.");
    await store.snapshotSite(id, iteration);

    store.mutate(id, (s) => ({
      ...s,
      phase: "review",
      team: s.team.map((a) => ({ ...a, status: "idle" as const, step: undefined })),
      events: [
        ...s.events,
        { id: uid(), at: Date.now(), kind: "system" as const, from: "system", text: `Version ${iteration} ist fertig. Fragen und Anmerkungen sind jetzt offen.` },
      ],
    }));
  }

  /** One agent turn: the model's answer, or the scripted one when no endpoint is configured. */
  private async turn(id: string, state: BuildState, agent: BuildAgent, iteration: number, feedback: string[]): Promise<string> {
    const uploads = await this.store.readUploads(id);
    const site = await this.store.readSite(id);

    if (!this.ai) {
      await sleep(2200);
      const names: TurnInput["names"] = {};
      for (const a of state.team) names[a.role] ??= a.name;
      return scriptedTurn({ role: agent.role, iteration, project: state, uploads, feedback, site, names });
    }

    const brain = await this.store.readBrain(id);
    const tasks = state.tasks.filter((t) => t.iteration === iteration);
    let budget = MAX_CONTEXT_CHARS;
    const docs = uploads.map((u) => {
      const part = u.content.slice(0, Math.max(0, budget));
      budget -= part.length;
      return part ? `--- ${u.name} ---\n${part}${part.length < u.content.length ? "\n[gekürzt]" : ""}` : `--- ${u.name} --- [aus Platzgründen ausgelassen]`;
    });

    const system = `Du bist ${agent.name}, ${ROLE_LABEL[agent.role]}-Agent in einem Team aus KI-Agenten (${state.team
      .map((a) => `${a.name}: ${ROLE_LABEL[a.role]}`)
      .join(", ")}). Gemeinsam baut ihr für einen Kunden eine statische Webseite, die Menschen danach in einer Vorschau prüfen.

${ROLE_BRIEF[agent.role]}

${FORMAT}`;

    const user = [
      `Projekt: ${state.name}\nKunde: ${state.client}\nBeschreibung: ${state.description || "keine"}\nIteration: ${iteration}`,
      feedback.length ? `Vom Team bestätigtes Feedback für diese Iteration:\n${feedback.map((f) => `- ${f}`).join("\n")}` : "",
      // The planner reads the raw uploads; everyone after works from the knowledge base it wrote.
      agent.role === "pm" || brain.length === 0 ? `Unterlagen des Kunden:\n${docs.join("\n\n") || "keine"}` : "",
      brain.length ? `Wissensbasis:\n${brain.map((b) => `## ${b.title}\n${b.content}`).join("\n\n")}` : "",
      tasks.length ? `Aufgaben dieser Iteration:\n${tasks.map((t) => `- [${ROLE_LABEL[t.role]}] ${t.title}`).join("\n")}` : "",
      site.length ? `Aktueller Stand der Seite:\n${site.map((f) => `=== FILE ${f.path} ===\n${f.content}`).join("\n")}` : "Es gibt noch keine Dateien.",
      "Erledige jetzt deinen Schritt.",
    ]
      .filter(Boolean)
      .join("\n\n");

    return this.ai.complete(system, user);
  }

  /** Publishes a turn piece by piece, so people can follow it on the board and in the preview. */
  private async apply(id: string, agent: BuildAgent, iteration: number, out: AgentOutput, pace: number): Promise<void> {
    const { store } = this;
    const state = store.peek(id);
    const byRole = (role: BuildRole) => state.team.find((a) => a.role === role);

    for (const doc of out.brain) {
      await store.putBrain(id, { path: `${slug(doc.title)}.md`, title: doc.title, content: doc.content });
      store.addEvent(id, { kind: "message", from: agent.id, to: "team", text: `Notiz im Second Brain: ${doc.title}` });
      await sleep(pace);
    }

    for (const t of out.tasks) {
      const owner = byRole(t.role) ?? agent;
      store.mutate(id, (s) => {
        const task: BuildTask = {
          id: uid(),
          key: `T-${s.tasks.length + 1}`,
          title: t.title,
          role: t.role,
          agentId: owner.id,
          status: "todo",
          iteration,
        };
        return {
          ...s,
          tasks: [...s.tasks, task],
          events: [...s.events, { id: uid(), at: Date.now(), kind: "task" as const, from: agent.id, to: owner.id, text: `${task.key} ${task.title}` }],
        };
      });
      await sleep(pace);
    }

    for (const m of out.messages) {
      const to = m.to === "team" ? "team" : (byRole(m.to)?.id ?? "team");
      if (to === agent.id) continue;
      store.addEvent(id, { kind: "message", from: agent.id, to, text: m.text });
      await sleep(pace);
    }

    // One file at a time: every write reloads the preview, so the page visibly grows.
    for (const file of out.files) {
      await store.writeSite(id, [file]);
      store.addEvent(id, { kind: "file", from: agent.id, text: `${file.path} geschrieben` });
      await sleep(pace);
    }

    if (out.report) {
      await store.putBrain(id, { path: `testbericht-v${iteration}.md`, title: `Testbericht Version ${iteration}`, content: out.report });
      store.addEvent(id, { kind: "message", from: agent.id, to: "team", text: `Testbericht: ${out.report.slice(0, 400)}` });
      await sleep(pace);
    }
  }

  /** Answers a question about the built site. Runs in the background; the answer arrives as a state change. */
  answer(id: string, questionId: string): void {
    void this.answerNow(id, questionId).catch((err) => {
      const text = describeAiError(err);
      try {
        this.store.mutate(id, (s) => ({
          ...s,
          questions: s.questions.map((q) => (q.id === questionId ? { ...q, answer: `Die Frage konnte nicht beantwortet werden: ${text}` } : q)),
        }));
      } catch {
        // project is gone
      }
    });
  }

  private async answerNow(id: string, questionId: string): Promise<void> {
    const state = await this.store.get(id);
    const question = state?.questions.find((q) => q.id === questionId);
    if (!state || !question) return;
    const site = await this.store.readSite(id);

    let answer: string;
    if (!this.ai) {
      await sleep(900);
      answer = scriptedAnswer(question.text, site.map((f) => f.path));
    } else {
      const brain = await this.store.readBrain(id);
      answer = await this.ai.complete(
        `Du bist der PM-Agent des Projekts „${state.name}“ für ${state.client}. Dein Team hat eine statische Webseite gebaut. Beantworte die Frage eines Teammitglieds kurz und konkret auf Deutsch (höchstens 5 Sätze), nur auf Grundlage der Wissensbasis und der Dateien. Wenn etwas geändert werden müsste, sag, dass es als Anmerkung für die nächste Iteration eingetragen werden soll.`,
        `Wissensbasis:\n${brain.map((b) => `## ${b.title}\n${b.content}`).join("\n\n") || "leer"}\n\nDateien der Seite:\n${site
          .map((f) => `=== FILE ${f.path} ===\n${f.content}`)
          .join("\n")}\n\nFrage von ${question.by}: ${question.text}`,
      );
    }
    this.store.mutate(id, (s) => ({ ...s, questions: s.questions.map((q) => (q.id === questionId ? { ...q, answer: answer.trim() } : q)) }));
  }
}
