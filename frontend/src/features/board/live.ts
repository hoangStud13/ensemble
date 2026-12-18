// Read side of the live build for Board, Orchestrator and Office. The server owns agents, tickets,
// decisions and events; nothing here advances or invents work, it only selects and groups.
import { getLang } from "../../lib/i18n";
import { PRIORITIES } from "../../lib/roles";
import { useBuild } from "../../lib/build";
import type { BuildAgent, BuildDecision, BuildEvent, BuildPhase, BuildTask } from "../../../../shared/build";

const NO_TEAM: BuildAgent[] = [];
const NO_TASKS: BuildTask[] = [];
const NO_DECISIONS: BuildDecision[] = [];
const NO_EVENTS: BuildEvent[] = [];

export interface Live {
  connected: boolean;
  phase: BuildPhase | undefined;
  iteration: number;
  team: BuildAgent[];
  tasks: BuildTask[];
  decisions: BuildDecision[];
  events: BuildEvent[];
  /** The server refuses ticket changes while the agents plan or build. */
  locked: boolean;
}

// The labels below are German i18n keys: render them with t() / <T k>.

export const LOCK_REASON = "Das Team arbeitet gerade. Tickets lassen sich erst danach ändern.";

export const isLocked = (phase: BuildPhase | undefined) => phase === "planning" || phase === "building";

export function useLive(): Live {
  const { state } = useBuild();
  return {
    connected: state !== null,
    phase: state?.phase,
    iteration: state?.iteration ?? 0,
    team: state?.team ?? NO_TEAM,
    tasks: state?.tasks ?? NO_TASKS,
    decisions: state?.decisions ?? NO_DECISIONS,
    events: state?.events ?? NO_EVENTS,
    locked: isLocked(state?.phase),
  };
}

export const PHASE_LABEL: Record<BuildPhase, string> = {
  planning: "Planung",
  setup: "Vorbereitung",
  building: "Umsetzung",
  review: "Prüfung",
  approved: "Freigegeben",
};

export const AGENT_STATE_LABEL: Record<BuildAgent["status"], string> = {
  idle: "Bereit",
  working: "Arbeitet",
  waiting: "Wartet auf Antwort",
  done: "Fertig",
};

/** CSS modifier of an agent status; "done" looks like idle. */
export const agentClass = (a: BuildAgent) => `agent--${a.status === "done" ? "idle" : a.status}`;

const rank = (t: BuildTask) => PRIORITIES.indexOf(t.priority);
export const byPriority = (a: BuildTask, b: BuildTask) => rank(a) - rank(b);

/** Tickets this one still waits for (dependencies that are not done). */
export function blockersOf(task: BuildTask, tasks: BuildTask[]): BuildTask[] {
  return task.dependsOn.map((id) => tasks.find((t) => t.id === id)).filter((t): t is BuildTask => !!t && t.status !== "done");
}

/** The agent that is busy with this ticket right now (working, or waiting for a decision). */
export const agentOnTask = (task: BuildTask, team: BuildAgent[]) =>
  team.find((a) => a.ticketId === task.id && (a.status === "working" || a.status === "waiting"));

/** The open decision an agent waits for. */
export const openDecisionOf = (agentId: string, decisions: BuildDecision[]) =>
  decisions.find((d) => d.agentId === agentId && !d.answer);

/** Clock time in the active UI language. */
export const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString(getLang() === "en" ? "en-GB" : "de-AT", { hour: "2-digit", minute: "2-digit" });

export type MsgKind = "delegate" | "handoff" | "return" | "review" | "answer" | "question";

/** Endpoint of a log entry in the diagram: agents keep their id, "team" is the people node. */
export const endpoint = (id: string) => (id === "team" ? "human" : id);

/** A message between two participants: from/to are agent ids or "team". */
export function msgKind(team: BuildAgent[], e: BuildEvent): MsgKind {
  const from = team.find((a) => a.id === e.from);
  const to = team.find((a) => a.id === e.to);
  if (e.kind === "decision") return "answer";
  if (e.to === "team") return "review";
  if (from?.role === "qa" && to && to.role !== "pm" && to.role !== "qa") return "return";
  if (to?.role === "qa" && from && from.role !== "pm") return "handoff";
  return "delegate";
}

export const isMessage = (e: BuildEvent) => e.kind === "message" && !!e.to;

