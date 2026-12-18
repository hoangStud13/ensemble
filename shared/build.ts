// Shared model of a project: members, team of agents, tickets, agent conversation, knowledge base,
// built site, feedback. Types only: every import of this file must be `import type`.
// The server owns this state, stores it under the project's prefix and streams it to every laptop.
// The HTTP routes that read and change it are listed in shared/api.ts.

export type BuildRole = "pm" | "frontend" | "backend" | "qa";

/**
 * planning: the PM agent reads the project context and cuts it into tickets
 * setup:    the plan is there; people answer open decisions, adjust tickets and start the team
 * building: the agents work through the tickets; feedback and questions are locked
 * review:   the team is done; everyone can ask, comment and confirm
 * approved: everyone confirmed without open feedback
 */
export type BuildPhase = "planning" | "setup" | "building" | "review" | "approved";

/** A person in the project. Only members may read or change it. */
export interface BuildMember {
  /** User id */
  id: string;
  name: string;
  avatar?: number;
  role: "owner" | "member";
  joinedAt: number;
}

export interface BuildAgent {
  id: string;
  role: BuildRole;
  name: string;
  avatar?: number;
  /** waiting: blocked by an open decision of the people */
  status: "idle" | "working" | "waiting" | "done";
  /** What the agent is doing right now, one short German sentence */
  step?: string;
  /** The ticket the agent is working on */
  ticketId?: string;
  /** Site files the agent touched in its current ticket */
  files: string[];
}

export type TicketStatus = "backlog" | "doing" | "qa" | "review" | "done";
export type TicketPriority = "hoch" | "mittel" | "niedrig";

/**
 * A ticket on the board. The PM agent creates them from the project context (and from feedback
 * in later iterations); people may add their own. Agents move them:
 * backlog → doing (agent works) → qa (QA checks) → review (waits for the people) → done (approved).
 */
export interface BuildTask {
  id: string;
  /** Human readable key, e.g. BIS-3 */
  key: string;
  title: string;
  description: string;
  role: BuildRole;
  priority: TicketPriority;
  status: TicketStatus;
  /** The agent that works on it */
  agentId?: string;
  createdBy: "pm" | "user";
  /** Ticket ids that have to be finished first */
  dependsOn: string[];
  /** QA test report, set when QA checked the ticket */
  report?: string;
  /** The iteration this ticket belongs to (1 = first build) */
  iteration: number;
}

export interface BuildEvent {
  id: string;
  at: number;
  /**
   * message: agent to agent or team; task: ticket created, moved or finished; file: site changed;
   * system: phase changes; feedback / confirm / decision: actions of people;
   * approval: a release that has to be on record with who, what and when (a version approved by
   * everyone, or a person signing off scope and costs of a customer draft)
   */
  kind: "message" | "task" | "file" | "system" | "feedback" | "confirm" | "decision" | "approval";
  /** Agent id, "system", or a person's name for actions of people */
  from: string;
  /** Agent id or "team" */
  to?: string;
  ticketId?: string;
  text: string;
}

/**
 * A question an agent asks the people before it can go on (Rückfrage, F07).
 * The first valid answer wins, holds for everyone and is stored in the knowledge base.
 */
export interface BuildDecision {
  id: string;
  agentId: string;
  ticketId?: string;
  text: string;
  options: string[];
  answer?: { option: string; by: string; at: number };
}

export interface BuildUpload {
  id: string;
  name: string;
  size: number;
  by: string;
  at: number;
}

export interface BuildFeedback {
  id: string;
  by: string;
  text: string;
  at: number;
  /** The iteration this feedback was given on */
  iteration: number;
}

/** A free question to the team about the built site, asked in the preview. */
export interface BuildQuestion {
  id: string;
  by: string;
  text: string;
  at: number;
  answer?: string;
}

export interface BuildSite {
  /** Counts up with every change, so clients know when to reload the preview */
  version: number;
  files: string[];
  updatedAt: number;
}

/** Index entry of a knowledge document; the content comes from GET …/brain. */
export interface BrainEntry {
  path: string;
  title: string;
  /** context: given by people at creation or uploaded; agent: written by an agent; decision: an answered Rückfrage */
  kind: "context" | "agent" | "decision";
  /** When the content last changed; clients reload the document when this moves */
  updatedAt?: number;
  /** Where a context document came from, e.g. "Upload", "Slack", "Text" (set for documents given by people) */
  source?: string;
}

export interface BuildState {
  projectId: string;
  name: string;
  client: string;
  description: string;
  createdAt: number;
  phase: BuildPhase;
  /** 0 before the first build, then 1, 2, … */
  iteration: number;
  members: BuildMember[];
  team: BuildAgent[];
  uploads: BuildUpload[];
  /** Knowledge base documents under the project's brain/ prefix. All of them go into every agent prompt. */
  brain: BrainEntry[];
  tasks: BuildTask[];
  decisions: BuildDecision[];
  events: BuildEvent[];
  site: BuildSite | null;
  feedback: BuildFeedback[];
  questions: BuildQuestion[];
  /**
   * User ids of the members that confirmed the current review round. Every member of the project
   * has to confirm, connected or not; names are looked up in `members`.
   */
  confirmed: string[];
  /** User ids of the members connected right now (shown as online, nothing more) */
  present: string[];
  /** live: a real AI endpoint is configured; scripted: built-in demo run without one */
  ai: "live" | "scripted";
  /** Which endpoint the agents use, e.g. "Grok (grok-4)" or "Demo-Lauf" */
  aiLabel: string;
  error?: string;
}

/** One knowledge document, as stored under brain/ */
export interface BrainFile extends BrainEntry {
  content: string;
}
