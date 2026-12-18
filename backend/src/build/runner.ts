import type { BrainFile, BuildAgent, BuildDecision, BuildRole, BuildState, BuildTask, TicketPriority } from "../../../shared/build";
import { AgentError, describeAiError, INTERNAL_RUN_ERROR, type AiClient } from "./ai";
import { automaticChecks } from "./checks";
import { parseAgentOutput, type AgentOutput, type ParsedTicket } from "./parse";
import {
  FORMAT_DEV,
  FORMAT_PLAN,
  FORMAT_PM_TICKET,
  FORMAT_QA,
  brainSection,
  projectSection,
  siteSection,
  systemPrompt,
  ticketDetail,
  ticketLine,
} from "./prompt";
import { loadRoles, ROLE_LABEL, ROLE_ORDER, type RoleSet } from "./roles";
import { scriptedAnswer, scriptedPlan, scriptedQa, scriptedTicket } from "./scripted";
import { currentIteration, event, memberNames, openDecisions, SCRIPTED_LABEL, uid, type ProjectStore } from "./store";

const sleep = (ms: number): Promise<void> => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const PRIORITY_RANK: Record<TicketPriority, number> = { hoch: 0, mittel: 1, niedrig: 2 };
/** Who takes a ticket when its role has no agent in the team. */
const FALLBACK: Record<BuildRole, BuildRole[]> = { pm: [], frontend: ["backend"], backend: ["frontend"], qa: [] };

export interface RunnerOptions {
  /** Pause between visible steps, so people can follow the board. 0 in tests. */
  paceMs?: number;
  /** How long a scripted agent "works" on one turn. 0 in tests. */
  thinkMs?: number;
  /** Role definitions; read from the agents folder when missing. */
  roles?: RoleSet;
  agentsDir?: string;
}

/**
 * Text for the people in the project. Only AI and agent failures carry a message written for them;
 * anything else (storage, file system, bugs) can contain internals such as paths or ARNs, so it is
 * logged here and replaced by a generic text.
 */
function describeError(id: string, err: unknown): string {
  const text = describeAiError(err);
  if (text) {
    console.error(`[${id}] agent run failed:`, text);
    return text.slice(0, 400);
  }
  console.error(`[${id}] agent run failed with an internal error:`, err);
  return INTERNAL_RUN_ERROR;
}

function contextText(brain: BrainFile[]): string {
  return brain.filter((b) => b.kind !== "agent").map((b) => `${b.title}\n${b.content}`).join("\n\n");
}

function keyPrefix(name: string): string {
  const letters = name
    .replace(/ä/gi, "A").replace(/ö/gi, "O").replace(/ü/gi, "U")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase();
  return letters.length >= 2 ? letters.slice(0, 3) : "T";
}

/** Next free ticket key like BIS-8. */
export function nextTicketKey(state: BuildState, offset = 0): string {
  const prefix = keyPrefix(state.name);
  let max = 0;
  for (const t of state.tasks) {
    const n = Number(/-(\d+)$/.exec(t.key)?.[1] ?? 0);
    if (n > max) max = n;
  }
  return `${prefix}-${max + 1 + offset}`;
}

/** The agent of `role` with the fewest tickets in this iteration, or one of a fallback role. */
export function pickAgent(state: BuildState, role: BuildRole, iteration: number, extra: Map<string, number> = new Map()): BuildAgent | undefined {
  for (const r of [role, ...FALLBACK[role]]) {
    const agents = state.team.filter((a) => a.role === r);
    if (agents.length === 0) continue;
    const load = (a: BuildAgent) => state.tasks.filter((t) => t.iteration === iteration && t.agentId === a.id).length + (extra.get(a.id) ?? 0);
    return [...agents].sort((a, b) => load(a) - load(b))[0];
  }
  return undefined;
}

/** True when following dependsOn from `from` reaches `target`. */
export function reaches(tasks: Pick<BuildTask, "id" | "dependsOn">[], from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(tasks.find((t) => t.id === id)?.dependsOn ?? []));
  }
  return false;
}

function sameKey(ref: string, key: string): boolean {
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (norm(ref) === norm(key)) return true;
  // A model may answer "3" for BIS-3.
  return /^\d+$/.test(ref) && key.endsWith(`-${ref}`);
}

/**
 * Runs the agents of a project. One job per project at a time: planning (PM cuts the context into
 * tickets), building (agents work the tickets one by one, QA checks them) or a feedback round.
 * Every step is a state change, so all connected laptops see the board, the agents and the site move.
 */
export class BuildRunner {
  private readonly running = new Set<string>();
  /** Tickets and decisions created by a plan that is still running, removed again when it fails. */
  private readonly planned = new Map<string, { tickets: Set<string>; decisions: Set<string> }>();
  readonly roles: RoleSet;
  private readonly pace: number;
  private readonly think: number;

  constructor(
    private readonly store: ProjectStore,
    private readonly ai: AiClient | null,
    options: RunnerOptions = {},
  ) {
    this.roles = options.roles ?? loadRoles(options.agentsDir);
    this.pace = options.paceMs ?? (ai ? 400 : 700);
    this.think = options.thinkMs ?? (ai ? 0 : 1500);
    store.describeAi = () => ({ mode: this.mode, label: ai?.label ?? SCRIPTED_LABEL });
    store.standardTeam = ROLE_ORDER.map((role) => ({ role, name: this.roles[role].name }));
  }

  get mode(): "live" | "scripted" {
    return this.ai ? "live" : "scripted";
  }

  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  /** Starts the PM planning in the background. */
  plan(id: string): void {
    this.launch(id, () => this.planJob(id, false));
  }

  /**
   * "Start" of the people: builds the open tickets of the current iteration, or lets the PM plan
   * (again) when the plan is missing: the iteration has no tickets yet, or confirmed feedback of the
   * previous version was never turned into PM tickets (a feedback round whose plan failed keeps the
   * tickets people added, but those alone would build without the feedback).
   * Returns false when a job is already running. Phase and open decisions are checked by the caller.
   */
  start(id: string): boolean {
    return this.launch(id, async () => {
      const s = this.store.peek(id);
      const cur = currentIteration(s);
      const tickets = s.tasks.filter((t) => t.iteration === cur);
      const feedbackUnplanned = cur >= 2 && s.feedback.some((f) => f.iteration === cur - 1) && !tickets.some((t) => t.createdBy === "pm");
      if (s.phase === "planning" || tickets.length === 0 || feedbackUnplanned) await this.planJob(id, cur >= 2);
      else await this.buildJob(id);
    });
  }

  /**
   * Everyone confirmed and there is feedback: the next iteration starts. The PM turns the feedback
   * into tickets; without an open decision the team builds right away.
   */
  feedbackRound(id: string): boolean {
    if (this.running.has(id)) return false;
    const s = this.store.peek(id);
    const next = s.iteration + 1;
    const notes = s.feedback.filter((f) => f.iteration === s.iteration).length;
    this.store.mutate(id, (st) => ({
      ...st,
      iteration: next,
      phase: "planning",
      confirmed: [],
      error: undefined,
      team: st.team.map((a) => ({ ...a, status: "idle" as const, step: undefined, ticketId: undefined })),
      // The reviewed tickets are finished; tickets people added for the next round stay open.
      tasks: st.tasks.map((t) => (t.iteration < next && t.status !== "done" ? { ...t, status: "done" as const } : t)),
      events: [...st.events, event("system", "system", `Iteration ${next} startet: ${notes} Anmerkung(en), bestätigt von ${memberNames(st, st.confirmed).join(", ")}.`)],
    }));
    return this.launch(id, () => this.planJob(id, true));
  }

  /** After an answer: agents stop waiting; in a feedback round the build continues by itself. */
  decisionAnswered(id: string): void {
    const s = this.store.peek(id);
    if (openDecisions(s).length > 0) return;
    this.store.mutate(id, (st) => ({
      ...st,
      team: st.team.map((a) => (a.status === "waiting" ? { ...a, status: "idle" as const, step: st.phase === "setup" && st.iteration < 2 ? "Bereit, wartet auf „Start“" : undefined } : a)),
    }));
    const cur = currentIteration(s);
    if (s.phase === "setup" && s.iteration >= 2 && !this.running.has(id) && s.tasks.some((t) => t.iteration === cur && t.status === "backlog")) {
      this.launch(id, () => this.buildJob(id));
    }
  }

  private launch(id: string, job: () => Promise<void>): boolean {
    if (this.running.has(id)) return false;
    this.running.add(id);
    let loaded = true;
    try {
      this.store.peek(id);
    } catch {
      loaded = false;
    }
    // Jobs start synchronously when the project is loaded, so the caller already sees the new phase.
    const run = loaded ? job() : this.store.get(id).then(job);
    void run
      .catch((err) => this.fail(id, err))
      .finally(() => {
        this.running.delete(id);
        this.planned.delete(id);
      });
    return true;
  }

  private fail(id: string, err: unknown): void {
    const text = describeError(id, err);
    const planned = this.planned.get(id);
    try {
      this.store.mutate(id, (s) => ({
        ...s,
        phase: "setup",
        error: text,
        team: s.team.map((a) => ({ ...a, status: "idle" as const, step: undefined, ticketId: undefined })),
        // An unfinished plan is removed, so "Start" plans again; unfinished tickets go back to the backlog.
        tasks: s.tasks
          .filter((t) => !planned?.tickets.has(t.id))
          .map((t) => (t.status === "doing" || t.status === "qa" ? { ...t, status: "backlog" as const } : t)),
        decisions: s.decisions.filter((d) => !planned?.decisions.has(d.id)),
        events: [...s.events, event("system", "system", `Abgebrochen: ${text}`)],
      }));
    } catch {
      // project is gone
    }
  }

  private setAgent(id: string, agentId: string, patch: Partial<BuildAgent>): void {
    this.store.mutate(id, (s) => ({ ...s, team: s.team.map((a) => (a.id === agentId ? { ...a, ...patch } : a)) }));
  }

  private setTicket(id: string, ticketId: string, patch: Partial<BuildTask>): void {
    this.store.mutate(id, (s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === ticketId ? { ...t, ...patch } : t)) }));
  }

  private names(state: BuildState): Partial<Record<BuildRole, string>> {
    const names: Partial<Record<BuildRole, string>> = {};
    for (const a of state.team) names[a.role] ??= a.name;
    return names;
  }

  /** Model turn, or the scripted one when no endpoint is configured. */
  private async complete(role: BuildRole, system: string, user: string, scripted: () => string): Promise<string> {
    if (!this.ai) {
      await sleep(this.think);
      return scripted();
    }
    // A role file may name its own model.
    const model = this.roles[role].model;
    return this.ai.complete(system, user, model ? { model } : undefined);
  }

  // ---------- planning ----------

  private async planJob(id: string, round: boolean): Promise<void> {
    const { store } = this;
    const start = store.peek(id);
    const cur = currentIteration(start);
    const pm = start.team.find((a) => a.role === "pm");
    if (!pm) throw new AgentError("Im Team fehlt ein PM-Agent, der planen kann.");
    const feedback = start.feedback.filter((f) => f.iteration === cur - 1).map((f) => f.text);
    // A round started only by tickets people added needs no plan: build them right away.
    if (round && feedback.length === 0 && start.tasks.some((t) => t.iteration === cur)) {
      await this.buildJob(id);
      return;
    }
    const planned = { tickets: new Set<string>(), decisions: new Set<string>() };
    this.planned.set(id, planned);

    store.mutate(id, (s) => ({
      ...s,
      phase: "planning",
      error: undefined,
      team: s.team.map((a) =>
        a.id === pm.id ? { ...a, status: "working" as const, ticketId: undefined, files: [], step: `Liest den Kontext (${s.brain.length} Dokumente im Second Brain)` } : a,
      ),
      events: [...s.events, event("system", pm.id, cur === 1 ? `${pm.name} plant das Projekt.` : `${pm.name} plant Iteration ${cur} aus ${feedback.length} Anmerkung(en).`)],
    }));
    await sleep(this.pace);

    const brain = await store.brainForPrompt(id);
    const site = await store.readSite(id);
    const state = store.peek(id);
    this.setAgent(id, pm.id, { step: feedback.length ? "Macht aus den Anmerkungen Tickets" : "Zerlegt die Aufgabe in Tickets" });

    const user = [
      projectSection(state, cur),
      brainSection(brain),
      feedback.length ? `# Bestätigte Anmerkungen zu Version ${cur - 1}\n${feedback.map((f) => `- ${f}`).join("\n")}` : "",
      state.tasks.length ? `# Bisherige Tickets\n${state.tasks.map((t) => ticketLine(t, state)).join("\n")}` : "",
      siteSection(site, false),
      cur === 1 ? "Erstelle jetzt den Plan für die erste Version." : `Erstelle jetzt den Plan für Iteration ${cur}.`,
    ]
      .filter(Boolean)
      .join("\n\n");
    const text = await this.complete("pm", systemPrompt(this.roles.pm, pm, state, FORMAT_PLAN), user, () =>
      scriptedPlan({ project: state, brain, decisions: state.decisions, tasks: state.tasks, iteration: cur, feedback }),
    );
    const out = parseAgentOutput(text);

    let tickets = out.tickets;
    if (tickets.length === 0) {
      if (feedback.length === 0) throw new AgentError("Der PM-Agent hat keine Tickets geliefert. Legt Tickets selbst an oder startet die Planung erneut.");
      // The model ignored the format: one ticket per confirmed note keeps the round going.
      tickets = feedback.map((f, i) => ({ ref: `#${i + 1}`, title: `Anmerkung umsetzen: ${f.slice(0, 100)}`, description: f, role: "frontend", priority: "hoch", dependsOn: [] }));
    }

    for (const [i, doc] of out.brain.slice(0, 2).entries()) {
      const path = i === 0 ? `plan/iteration-${cur}.md` : store.brainPathFor(store.peek(id), "notizen", doc.title);
      await store.putBrain(id, { path, title: i === 0 ? `Plan Iteration ${cur}` : doc.title, kind: "agent", content: doc.content });
      store.addEvent(id, "message", pm.id, `Plan im Second Brain: ${i === 0 ? `Plan Iteration ${cur}` : doc.title}`, { to: "team" });
    }

    await this.addPlannedTickets(id, pm, cur, tickets, out, planned);

    const after = store.peek(id);
    const open = openDecisions(after);
    const waitingAgents = new Set([pm.id, ...open.map((d) => after.tasks.find((t) => t.id === d.ticketId)?.agentId).filter((x): x is string => !!x)]);
    const count = after.tasks.filter((t) => t.iteration === cur).length;
    store.mutate(id, (s) => ({
      ...s,
      phase: "setup",
      team: s.team.map((a) =>
        open.length && waitingAgents.has(a.id)
          ? { ...a, status: "waiting" as const, ticketId: undefined, step: "Wartet auf eure Antwort zur Rückfrage" }
          : a.id === pm.id
            ? { ...a, status: "idle" as const, step: undefined }
            : a,
      ),
      events: [
        ...s.events,
        event("system", "system", `Plan steht: ${count} Ticket(s) für Iteration ${cur}${open.length ? `, ${open.length} Rückfrage(n) offen` : ""}.`),
      ],
    }));
    this.planned.delete(id);

    if (round && open.length === 0) await this.buildJob(id);
  }

  /** Puts the plan's tickets on the board one by one, then its decisions and messages. */
  private async addPlannedTickets(id: string, pm: BuildAgent, cur: number, parsed: ParsedTicket[], out: AgentOutput, planned: { tickets: Set<string>; decisions: Set<string> }): Promise<void> {
    const { store } = this;
    const base = store.peek(id);
    const ids = parsed.map(() => uid());
    const byRef = new Map<string, string>();
    parsed.forEach((t, i) => byRef.set(t.ref.toUpperCase(), ids[i]!));
    const resolve = (ref: string): string | undefined => {
      const r = ref.toUpperCase();
      return byRef.get(r) ?? byRef.get(`T${r}`) ?? base.tasks.find((t) => sameKey(ref, t.key))?.id;
    };

    const load = new Map<string, number>();
    const drafts: BuildTask[] = parsed.map((t, i) => {
      const agent = pickAgent(base, t.role, cur, load);
      if (agent) load.set(agent.id, (load.get(agent.id) ?? 0) + 1);
      return {
        id: ids[i]!,
        key: nextTicketKey(base, i),
        title: t.title,
        description: t.description,
        role: t.role,
        priority: t.priority,
        status: "backlog",
        agentId: agent?.id,
        createdBy: "pm",
        dependsOn: [],
        iteration: cur,
      };
    });
    // Dependencies after all ids exist; one that would close a cycle is dropped.
    parsed.forEach((t, i) => {
      for (const ref of t.dependsOn) {
        const dep = resolve(ref);
        const all = [...base.tasks, ...drafts];
        if (dep && dep !== drafts[i]!.id && !drafts[i]!.dependsOn.includes(dep) && !reaches(all, dep, drafts[i]!.id)) drafts[i]!.dependsOn.push(dep);
      }
    });

    for (const t of drafts) {
      planned.tickets.add(t.id);
      const agent = base.team.find((a) => a.id === t.agentId);
      store.mutate(id, (s) => ({
        ...s,
        tasks: [...s.tasks, t],
        team: s.team.map((a) => (a.id === pm.id ? { ...a, step: `Legt ${t.key} an: ${t.title}` } : a)),
        events: [
          ...s.events,
          event("task", pm.id, `${t.key} angelegt: ${t.title} (${ROLE_LABEL[t.role]}, ${t.priority})${agent ? ` → ${agent.name}` : ""}`, { to: agent?.id ?? "team", ticketId: t.id }),
        ],
      }));
      await sleep(this.pace);
    }

    for (const d of out.decisions) {
      const decision: BuildDecision = { id: uid(), agentId: pm.id, ticketId: d.ticket ? resolve(d.ticket) : undefined, text: d.text, options: d.options };
      planned.decisions.add(decision.id);
      store.mutate(id, (s) => ({
        ...s,
        decisions: [...s.decisions, decision],
        events: [...s.events, event("message", pm.id, `Rückfrage: ${d.text} (${d.options.join(" / ")})`, { to: "team", ticketId: decision.ticketId })],
      }));
      await sleep(this.pace);
    }

    await this.postMessages(id, pm, out);
  }

  private async postMessages(id: string, from: BuildAgent, out: AgentOutput, ticketId?: string): Promise<void> {
    for (const m of out.messages) {
      const state = this.store.peek(id);
      const to = m.to === "team" ? "team" : (state.team.find((a) => a.role === m.to && a.id !== from.id)?.id ?? "team");
      this.store.addEvent(id, "message", from.id, m.text, { to, ticketId });
      await sleep(this.pace / 2);
    }
  }

  // ---------- building ----------

  /** The next ticket to work: open, not a QA ticket, dependencies done, highest priority first. */
  private nextTicket(state: BuildState, cur: number): BuildTask | undefined {
    const open = state.tasks.filter((t) => t.iteration === cur && t.role !== "qa" && (t.status === "backlog" || t.status === "doing"));
    if (open.length === 0) return undefined;
    const ready = open.filter((t) =>
      t.dependsOn.every((d) => {
        const dep = state.tasks.find((x) => x.id === d);
        // QA tickets are checked at the end, so they never block building.
        return !dep || dep.role === "qa" || dep.status === "qa" || dep.status === "review" || dep.status === "done";
      }),
    );
    const pool = ready.length ? ready : open;
    return [...pool].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || state.tasks.indexOf(a) - state.tasks.indexOf(b))[0];
  }

  private async buildJob(id: string): Promise<void> {
    const { store } = this;
    const start = store.peek(id);
    const cur = currentIteration(start);
    const count = start.tasks.filter((t) => t.iteration === cur && t.status !== "review" && t.status !== "done").length;
    store.mutate(id, (s) => ({
      ...s,
      phase: "building",
      iteration: cur,
      confirmed: [],
      error: undefined,
      team: s.team.map((a) => ({ ...a, status: "idle" as const, step: undefined, ticketId: undefined })),
      events: [...s.events, event("system", "system", `Das Team startet Iteration ${cur} mit ${count} offenen Ticket(s).`)],
    }));

    for (let guard = 0; guard < 50; guard++) {
      const next = this.nextTicket(store.peek(id), cur);
      if (!next) break;
      await this.work(id, next.id, 1);
    }

    const toCheck = store.peek(id).tasks.filter((t) => t.iteration === cur && (t.status === "qa" || (t.role === "qa" && (t.status === "backlog" || t.status === "doing"))));
    const failed = await this.qaPass(id, cur, toCheck.map((t) => t.id), 1);
    if (failed.length > 0) {
      for (const ticketId of failed) await this.work(id, ticketId, 2);
      await this.qaPass(id, cur, failed, 2);
    }

    const done = store.peek(id);
    if (!done.site) throw new AgentError("Die Agenten haben keine Seite geliefert.");
    await store.snapshotSite(id, cur);
    const waiting = done.tasks.filter((t) => t.iteration === cur && t.status === "review").length;
    store.mutate(id, (s) => ({
      ...s,
      phase: "review",
      team: s.team.map((a) => ({ ...a, status: "idle" as const, step: undefined, ticketId: undefined })),
      events: [...s.events, event("system", "system", `Version ${cur} ist fertig: ${waiting} Ticket(s) warten auf eure Durchsicht.`)],
    }));
  }

  private agentFor(state: BuildState, t: BuildTask): BuildAgent | undefined {
    return state.team.find((a) => a.id === t.agentId) ?? pickAgent(state, t.role, t.iteration);
  }

  /** One agent works one ticket: reads, writes files one at a time, hands over to QA. */
  private async work(id: string, ticketId: string, attempt: number): Promise<void> {
    const { store } = this;
    const state = store.peek(id);
    const ticket = state.tasks.find((t) => t.id === ticketId);
    if (!ticket) return;
    const agent = this.agentFor(state, ticket);
    if (!agent) throw new AgentError(`Im Team fehlt ein Agent für ${ROLE_LABEL[ticket.role]} (${ticket.key}).`);
    const qa = state.team.find((a) => a.role === "qa");

    store.mutate(id, (s) => ({
      ...s,
      tasks: s.tasks.map((t) => (t.id === ticketId ? { ...t, status: "doing" as const, agentId: agent.id } : t)),
      team: s.team.map((a) =>
        a.id === agent.id
          ? { ...a, status: "working" as const, ticketId, files: [], step: attempt > 1 ? `Liest den Testbericht zu ${ticket.key}` : `Liest den Kontext für ${ticket.key}` }
          : a,
      ),
      events: [
        ...s.events,
        event("task", agent.id, attempt > 1 ? `${agent.name} bessert ${ticket.key} nach (Testbericht von QA).` : `${agent.name} übernimmt ${ticket.key}: ${ticket.title}`, { ticketId }),
      ],
    }));
    await sleep(this.pace);

    const brain = await store.brainForPrompt(id);
    const site = await store.readSite(id);
    const now = store.peek(id);
    const current = now.tasks.find((t) => t.id === ticketId) ?? ticket;
    this.setAgent(id, agent.id, { step: ticket.role === "pm" ? `Schreibt „${ticket.title}“` : `Arbeitet an ${ticket.key}: ${ticket.title}` });

    const inbox = now.events
      .filter((e) => e.kind === "message" && (e.to === agent.id || e.to === "team") && e.from !== agent.id)
      .slice(-6)
      .map((e) => `- ${now.team.find((a) => a.id === e.from)?.name ?? e.from}: ${e.text}`);
    const user = [
      projectSection(now, current.iteration),
      brainSection(brain),
      `# Tickets dieser Iteration\n${now.tasks.filter((t) => t.iteration === current.iteration).map((t) => ticketLine(t, now)).join("\n")}`,
      `# Dein Ticket\n${ticketDetail(current, now)}`,
      attempt > 1 && current.report ? `# Testbericht von QA (bitte genau diese Punkte beheben)\n${current.report}` : "",
      inbox.length ? `# Nachrichten an dich\n${inbox.join("\n")}` : "",
      siteSection(site, ticket.role !== "pm"),
      `Bearbeite jetzt ${current.key}.`,
    ]
      .filter(Boolean)
      .join("\n\n");
    const format = ticket.role === "pm" ? FORMAT_PM_TICKET : FORMAT_DEV;
    const text = await this.complete(agent.role, systemPrompt(this.roles[agent.role], agent, now, format), user, () =>
      scriptedTicket({ project: now, brain, decisions: now.decisions, tasks: now.tasks, iteration: current.iteration, ticket: current, attempt, site, names: this.names(now) }),
    );
    const out = parseAgentOutput(text);

    if (ticket.role === "pm") {
      const docs = out.brain.length ? out.brain : out.report ? [{ title: ticket.title, content: out.report }] : [];
      for (const doc of docs.slice(0, 2)) {
        const path = store.brainPathFor(store.peek(id), "entwuerfe", doc.title);
        await store.putBrain(id, { path, title: doc.title, kind: "agent", content: doc.content });
        store.addEvent(id, "message", agent.id, `Dokument im Second Brain: ${doc.title}`, { to: "team", ticketId });
        await sleep(this.pace);
      }
      if (docs.length === 0) store.addEvent(id, "message", agent.id, `${ticket.key}: kein Dokument geliefert.`, { to: "team", ticketId });
    } else {
      for (const file of out.files) {
        this.setAgent(id, agent.id, { step: `Schreibt ${file.path}` });
        const written = await store.writeSite(id, [file]);
        if (written.length) {
          store.mutate(id, (s) => ({
            ...s,
            team: s.team.map((a) => (a.id === agent.id ? { ...a, files: [...new Set([...a.files, file.path])] } : a)),
            events: [...s.events, event("file", agent.id, `${file.path} geschrieben (${ticket.key})`, { ticketId })],
          }));
        } else {
          store.addEvent(id, "system", "system", `${file.path} übersprungen: die Seite hat schon die höchstens erlaubte Zahl an Dateien.`, { ticketId });
        }
        await sleep(this.pace);
      }
      if (out.files.length === 0) store.addEvent(id, "message", agent.id, `${ticket.key}: keine Dateiänderung geliefert.`, { to: "team", ticketId });
      for (const doc of out.brain.slice(0, 1)) {
        const path = store.brainPathFor(store.peek(id), "notizen", doc.title);
        await store.putBrain(id, { path, title: doc.title, kind: "agent", content: doc.content });
        store.addEvent(id, "message", agent.id, `Notiz im Second Brain: ${doc.title}`, { to: "team", ticketId });
      }
    }

    await this.postMessages(id, agent, out, ticketId);

    if (qa) {
      store.mutate(id, (s) => ({
        ...s,
        tasks: s.tasks.map((t) => (t.id === ticketId ? { ...t, status: "qa" as const } : t)),
        team: s.team.map((a) => (a.id === agent.id ? { ...a, status: "idle" as const, step: undefined, ticketId: undefined } : a)),
        events: [...s.events, event("task", agent.id, `${ticket.key} an ${qa.name} (QA) übergeben.`, { to: qa.id, ticketId })],
      }));
    } else {
      store.mutate(id, (s) => ({
        ...s,
        tasks: s.tasks.map((t) => (t.id === ticketId ? { ...t, status: "review" as const, report: "Kein QA-Agent im Team: nicht geprüft." } : t)),
        team: s.team.map((a) => (a.id === agent.id ? { ...a, status: "idle" as const, step: undefined, ticketId: undefined } : a)),
      }));
    }
    await sleep(this.pace);
  }

  /**
   * QA checks a batch of tickets in one turn. Passed tickets wait for the people ("review"); failed
   * ones go back to their agent with the report, once. Returns the ids that went back.
   */
  private async qaPass(id: string, cur: number, ticketIds: string[], round: number): Promise<string[]> {
    const { store } = this;
    if (ticketIds.length === 0) return [];
    const state = store.peek(id);
    const qa = state.team.find((a) => a.role === "qa");
    if (!qa) {
      store.mutate(id, (s) => ({
        ...s,
        tasks: s.tasks.map((t) => (ticketIds.includes(t.id) ? { ...t, status: "review" as const, report: "Kein QA-Agent im Team: nicht geprüft." } : t)),
      }));
      return [];
    }
    const own = state.tasks.find((t) => ticketIds.includes(t.id) && t.role === "qa");
    store.mutate(id, (s) => ({
      ...s,
      tasks: s.tasks.map((t) => (ticketIds.includes(t.id) && t.role === "qa" ? { ...t, status: "doing" as const, agentId: qa.id } : t)),
      team: s.team.map((a) => (a.id === qa.id ? { ...a, status: "working" as const, ticketId: own?.id, files: [], step: round > 1 ? "Prüft die Nachbesserungen" : "Liest Tickets und Regeln" } : a)),
      events: [
        ...s.events,
        event("task", qa.id, `${qa.name} prüft ${s.tasks.filter((t) => ticketIds.includes(t.id)).map((t) => t.key).join(", ")}${round > 1 ? " (Nachprüfung)" : ""}.`, { to: "team" }),
      ],
    }));
    await sleep(this.pace);

    const brain = await store.brainForPrompt(id);
    const site = await store.readSite(id);
    const checks = automaticChecks(site, contextText(brain));
    this.setAgent(id, qa.id, { step: "Führt die automatischen Prüfungen aus" });
    store.addEvent(id, "message", qa.id, `Automatische Prüfungen: ${checks.ok ? "keine Befunde" : "Befunde gefunden"}. ${checks.lines[0] ?? ""}`, { to: "team" });
    await sleep(this.pace);

    const now = store.peek(id);
    const tickets = now.tasks.filter((t) => ticketIds.includes(t.id));
    this.setAgent(id, qa.id, { step: `Prüft ${tickets.map((t) => t.key).join(", ")} gegen Beschreibung und Regeln` });
    const user = [
      projectSection(now, cur),
      brainSection(brain),
      `# Zu prüfende Tickets\n${tickets
        .map((t) => {
          const by = now.team.find((a) => a.id === t.agentId);
          return `## ${ticketDetail(t, now)}\nUmgesetzt von: ${by ? `${by.name} (${ROLE_LABEL[by.role]})` : "–"}${t.report && round > 1 ? `\nVoriger Testbericht:\n${t.report}` : ""}`;
        })
        .join("\n\n")}`,
      `# Automatische Prüfungen\n${checks.lines.join("\n")}`,
      siteSection(site),
      round > 1 ? "Prüfe jetzt, ob die Befunde behoben sind." : "Prüfe jetzt jedes Ticket.",
    ].join("\n\n");
    const text = await this.complete("qa", systemPrompt(this.roles.qa, qa, now, FORMAT_QA), user, () =>
      scriptedQa({ project: now, brain, decisions: now.decisions, tasks: now.tasks, iteration: cur, tickets, round, site }),
    );
    const out = parseAgentOutput(text);

    const failed: string[] = [];
    for (const t of tickets) {
      const res = out.results.find((r) => sameKey(r.ticket, t.key));
      const report = (res?.report ?? out.report?.slice(0, 1500) ?? "QA hat zu diesem Ticket keinen eigenen Bericht geschrieben.").trim();
      // A QA ticket is the check itself: it is done once QA reported on it.
      const pass = t.role === "qa" || (res ? res.pass : true);
      const owner = now.team.find((a) => a.id === t.agentId);
      if (pass) {
        this.store.mutate(id, (s) => ({
          ...s,
          tasks: s.tasks.map((x) => (x.id === t.id ? { ...x, status: "review" as const, report } : x)),
          events: [...s.events, event("task", qa.id, `${t.key} bestanden${round > 1 ? " (nach Nachbesserung)" : ""}.`, { to: "team", ticketId: t.id })],
        }));
      } else if (round === 1) {
        failed.push(t.id);
        this.store.mutate(id, (s) => ({
          ...s,
          tasks: s.tasks.map((x) => (x.id === t.id ? { ...x, status: "doing" as const, report } : x)),
          events: [
            ...s.events,
            event("task", qa.id, `${t.key} zurück an ${owner?.name ?? "das Team"}: ${report.split("\n").find((l) => /fehler|fehlt|falsch|✗/i.test(l)) ?? report.split("\n")[0]}`, {
              to: owner?.id ?? "team",
              ticketId: t.id,
            }),
          ],
        }));
      } else {
        this.store.mutate(id, (s) => ({
          ...s,
          tasks: s.tasks.map((x) => (x.id === t.id ? { ...x, status: "review" as const, report: `Nach der Nachbesserung weiterhin offen:\n${report}` } : x)),
          events: [...s.events, event("task", qa.id, `${t.key} hat nach der Nachbesserung weiterhin Befunde, die Menschen entscheiden.`, { to: "team", ticketId: t.id })],
        }));
      }
      await sleep(this.pace);
    }

    if (out.report) {
      const title = `Testbericht Version ${cur}${round > 1 ? " (Nachprüfung)" : ""}`;
      await store.putBrain(id, { path: `tests/testbericht-v${cur}${round > 1 ? "-nachpruefung" : ""}.md`, title, kind: "agent", content: out.report });
      store.addEvent(id, "message", qa.id, `${title} liegt im Second Brain.`, { to: "team" });
    }
    await this.postMessages(id, qa, out);
    this.setAgent(id, qa.id, { status: "idle", step: undefined, ticketId: undefined });
    return failed;
  }

  // ---------- questions about the built site ----------

  /** Answers a question about the built site. Runs in the background; the answer arrives as a state change. */
  answer(id: string, questionId: string): void {
    void this.answerNow(id, questionId).catch((err) => {
      const text = describeError(id, err);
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
    const pm = state.team.find((a) => a.role === "pm");

    let answer: string;
    if (!this.ai) {
      await sleep(Math.min(this.think, 900));
      answer = scriptedAnswer(question.text, site.map((f) => f.path));
    } else {
      const brain = await this.store.brainForPrompt(id);
      answer = await this.ai.complete(
        `Du bist ${pm?.name ?? "der PM-Agent"}, PM-Agent des Projekts „${state.name}“ für ${state.client || "einen Kunden"}. Dein Team hat eine statische Webseite gebaut. Beantworte die Frage eines Teammitglieds kurz und konkret auf Deutsch (höchstens 5 Sätze), nur auf Grundlage der Wissensbasis und der Dateien. Wenn etwas geändert werden müsste, sag, dass es als Anmerkung für die nächste Iteration eingetragen werden soll.`,
        `${brainSection(brain)}\n\n${siteSection(site)}\n\nFrage von ${question.by}: ${question.text}`,
      );
    }
    this.store.mutate(id, (s) => ({ ...s, questions: s.questions.map((q) => (q.id === questionId ? { ...q, answer: answer.trim().slice(0, 2000) } : q)) }));
  }
}
