// Shared model of a project build: phases, team, tasks, agent conversation, built site, feedback.
// Types only: every import of this file must be `import type`.
// The server owns this state, stores it under the project's prefix and streams it to every laptop.

export type BuildRole = "pm" | "frontend" | "backend" | "qa";

/**
 * setup:    collecting uploads and the team, nothing built yet
 * building: the agents work; questions and feedback are locked
 * review:   the team is done; everyone can ask, comment and confirm
 * approved: everyone confirmed without open feedback
 */
export type BuildPhase = "setup" | "building" | "review" | "approved";

export interface BuildAgent {
  id: string;
  role: BuildRole;
  name: string;
  avatar?: number;
  status: "idle" | "working" | "done";
  /** What the agent is doing right now */
  step?: string;
}

export interface BuildTask {
  id: string;
  key: string;
  title: string;
  role: BuildRole;
  agentId: string;
  status: "todo" | "doing" | "done";
  iteration: number;
}

export interface BuildEvent {
  id: string;
  at: number;
  /** message: agent to agent or team; task: created or finished; file: site changed; system: phase changes */
  kind: "message" | "task" | "file" | "system" | "feedback" | "confirm";
  /** Agent id, or a person's name for feedback and confirmations */
  from: string;
  /** Agent id or "team" */
  to?: string;
  text: string;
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

export interface BuildState {
  projectId: string;
  name: string;
  client: string;
  description: string;
  phase: BuildPhase;
  /** 0 before the first build, then 1, 2, … */
  iteration: number;
  team: BuildAgent[];
  uploads: BuildUpload[];
  /** Knowledge base documents under the project's brain/ prefix */
  brain: { path: string; title: string }[];
  tasks: BuildTask[];
  events: BuildEvent[];
  site: BuildSite | null;
  feedback: BuildFeedback[];
  questions: BuildQuestion[];
  /** Names that confirmed the current review round */
  confirmed: string[];
  /** Names connected right now; everyone here has to confirm */
  present: string[];
  /** live: a real AI endpoint is configured; scripted: built-in demo run without one */
  ai: "live" | "scripted";
  error?: string;
}

/** Sent by the first client that opens a project, so the server knows name and team. */
export interface BuildInit {
  name: string;
  client: string;
  description: string;
  team: { id: string; role: BuildRole; name: string; avatar?: number }[];
}

/** One knowledge document, as stored under brain/ */
export interface BrainFile {
  path: string;
  title: string;
  content: string;
}
