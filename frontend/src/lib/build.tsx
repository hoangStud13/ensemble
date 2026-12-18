// Client side of one open project: the server owns the whole state (members, team, tickets,
// decisions, agent conversation, knowledge base, built site) and streams it over SSE. This file
// follows that stream, offers the actions, and projects the state onto the `Project` view model.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { BrainDocInput, TicketInput, TicketPatch } from "../../../shared/api";
import type { BrainFile, BuildAgent, BuildEvent, BuildState } from "../../../shared/build";
import { api, ApiError, errorMessage, joinUrl, streamUrl } from "./api";
import type { LocalProject } from "./store";
import { useStore } from "./store";
import type { Agent, AgentStatus, BrainDoc, LogEntry, Member, Project, Question, Ticket } from "./types";

export type BuildStatus = "connecting" | "online" | "offline";
/** forbidden: the user is not a member (403); missing: no such project (404) */
export type BuildAccess = "ok" | "forbidden" | "missing";

export interface Build {
  status: BuildStatus;
  /** Live server state of the open project; null until the server answered */
  state: BuildState | null;
  /** Knowledge documents with content */
  brain: BrainFile[];
  /** Display name of the logged-in user */
  me: string;
  /** User id of the logged-in user; `state.confirmed` and `state.present` hold user ids */
  meId: string;
  /** An action other than an upload is running */
  busy: boolean;
  /** An upload is running; kept apart so a long upload does not lock unrelated buttons */
  uploading: boolean;
  /** Message of the last failed action, shown next to the controls; clears itself after a while */
  actionError: string | null;
  /** Whether the project could be opened at all */
  access: BuildAccess;
  // Every action resolves to true on success and false on failure (the reason is in actionError),
  // so callers clear their input or close a dialog only when the server took the change.
  upload(file: File): Promise<boolean>;
  start(): Promise<boolean>;
  sendFeedback(text: string): Promise<boolean>;
  ask(text: string): Promise<boolean>;
  confirm(): Promise<boolean>;
  createTicket(input: TicketInput): Promise<boolean>;
  updateTicket(ticketId: string, patch: TicketPatch): Promise<boolean>;
  deleteTicket(ticketId: string): Promise<boolean>;
  answerDecision(decisionId: string, option: string): Promise<boolean>;
  saveBrainDoc(doc: BrainDocInput): Promise<boolean>;
  deleteBrainDoc(path: string): Promise<boolean>;
  /** Puts a release on record (who, what, when) as an "approval" event, e.g. a reviewed customer draft */
  logApproval(text: string): Promise<boolean>;
  /** Full join URL; throws (and sets actionError) when the server refuses */
  invite(): Promise<string>;
}

const BuildContext = createContext<Build | null>(null);

export function useBuild(): Build {
  const build = useContext(BuildContext);
  if (!build) throw new Error("useBuild outside BuildProvider");
  return build;
}

const RETRY_MS = 3000;
/** How long the message of a failed action stays visible */
const ERROR_MS = 8000;

type ActionKind = "action" | "upload";

export function BuildProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const { user } = useStore();
  const me = user?.name ?? "Gast";
  const meId = user?.id ?? "";
  const [status, setStatus] = useState<BuildStatus>("connecting");
  const [state, setState] = useState<BuildState | null>(null);
  const [brain, setBrain] = useState<BrainFile[]>([]);
  const [access, setAccess] = useState<BuildAccess>("ok");
  const [actionError, setActionError] = useState<string | null>(null);
  const [running, setRunning] = useState<Record<ActionKind, number>>({ action: 0, upload: 0 });

  // Connect: load the state (this also tells 403/404 apart), fetch a single-use stream ticket, then follow
  // the stream. Every reconnect starts over here: the ticket in the old URL is spent, so the browser's own
  // EventSource retry could never succeed.
  useEffect(() => {
    let disposed = false;
    let source: EventSource | null = null;
    let retry: number | undefined;
    setState(null);
    setBrain([]);
    setAccess("ok");
    setStatus("connecting");

    const again = () => {
      if (!disposed) retry = window.setTimeout(() => void connect(), RETRY_MS);
    };

    const connect = async () => {
      try {
        const first = await api.state(projectId);
        if (disposed) return;
        setState(first);
      } catch (err) {
        if (disposed) return;
        setStatus("offline");
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAccess(err.status === 403 ? "forbidden" : "missing");
          return;
        }
        if (err instanceof ApiError && err.status === 401) return; // the store logs out
        again();
        return;
      }
      let ticket: string;
      try {
        ticket = (await api.streamTicket(projectId)).ticket;
      } catch {
        if (disposed) return;
        setStatus("offline");
        again(); // 401/403/404 show up in the state request of the next attempt
        return;
      }
      if (disposed) return;
      source = new EventSource(streamUrl(projectId, ticket));
      source.onopen = () => setStatus("online");
      source.onmessage = (ev) => {
        try {
          setState(JSON.parse(String(ev.data)) as BuildState);
          setStatus("online");
        } catch {
          // ignore a malformed message, the next one carries the full state again
        }
      };
      source.onerror = () => {
        setStatus("offline");
        source?.close();
        source = null;
        again();
      };
    };
    void connect();

    return () => {
      disposed = true;
      window.clearTimeout(retry);
      source?.close();
    };
  }, [projectId]);

  const reloadBrain = useCallback(async () => {
    try {
      setBrain(await api.brain(projectId));
    } catch {
      // keep the last known documents; the next state change tries again
    }
  }, [projectId]);

  // Knowledge base: fetch again whenever the index changes.
  const brainKey = state ? brainIndexKey(state) : null;
  useEffect(() => {
    if (brainKey === null) return;
    let stale = false;
    api
      .brain(projectId)
      .then((docs) => !stale && setBrain(docs))
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [projectId, brainKey]);

  // The error message belongs to the moment it happened: drop it after a while and when the phase moves on.
  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(null), ERROR_MS);
    return () => window.clearTimeout(timer);
  }, [actionError]);
  const phase = state?.phase;
  useEffect(() => setActionError(null), [phase]);

  /** Runs one action; the answer is the new state, shown right away (the stream follows). */
  const act = useCallback(async (run: () => Promise<BuildState>, kind: ActionKind = "action"): Promise<boolean> => {
    setRunning((r) => ({ ...r, [kind]: r[kind] + 1 }));
    setActionError(null);
    try {
      setState(await run());
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    } finally {
      setRunning((r) => ({ ...r, [kind]: r[kind] - 1 }));
    }
  }, []);

  // Stable, so a dialog can ask for the link once when it opens and not on every stream message.
  const invite = useCallback(async () => {
    try {
      return joinUrl((await api.invite(projectId)).token);
    } catch (err) {
      setActionError(errorMessage(err));
      throw err;
    }
  }, [projectId]);

  const build = useMemo<Build>(
    () => ({
      status,
      state,
      brain,
      me,
      meId,
      busy: running.action > 0,
      uploading: running.upload > 0,
      actionError,
      access,
      upload: (file) => act(async () => api.upload(projectId, { name: file.name, content: await file.text() }), "upload"),
      start: () => act(() => api.start(projectId)),
      sendFeedback: (text) => act(() => api.feedback(projectId, text)),
      ask: (text) => act(() => api.question(projectId, text)),
      confirm: () => act(() => api.confirm(projectId)),
      createTicket: (input) => act(() => api.createTicket(projectId, input)),
      updateTicket: (ticketId, patch) => act(() => api.updateTicket(projectId, ticketId, patch)),
      deleteTicket: (ticketId) => act(() => api.deleteTicket(projectId, ticketId)),
      answerDecision: (decisionId, option) => act(() => api.answerDecision(projectId, decisionId, option)),
      saveBrainDoc: (doc) =>
        act(async () => {
          const next = await api.saveBrainDoc(projectId, doc);
          // Same path keeps the index unchanged, so fetch the new content explicitly.
          void reloadBrain();
          return next;
        }),
      deleteBrainDoc: (path) => act(() => api.deleteBrainDoc(projectId, path)),
      logApproval: (text) => act(() => api.approval(projectId, text)),
      invite,
    }),
    [status, state, brain, me, meId, running, actionError, access, act, projectId, reloadBrain, invite],
  );

  return <BuildContext.Provider value={build}>{children}</BuildContext.Provider>;
}

/**
 * Changes whenever a knowledge document is added, renamed, edited, re-uploaded or removed: updatedAt
 * moves on every content change, also one made by another member under the same path.
 */
export function brainIndexKey(state: Pick<BuildState, "brain">): string {
  return state.brain.map((b) => `${b.path}\u0000${b.title}\u0000${b.updatedAt ?? ""}`).join("\u0001");
}

// ---------------------------------------------------------------------------------------------
// Projection of the server state onto the view model used by the workspace tabs

const MEMBER_COLORS = ["#6e56cf", "#0090ff", "#e5484d", "#30a46c", "#f76b15", "#d6409f", "#12a594", "#8e4ec6"];

/** Stable colour per person, the same on every laptop. */
export function memberColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MEMBER_COLORS[h % MEMBER_COLORS.length]!;
}

function agentStatus(status: BuildAgent["status"]): AgentStatus {
  return status === "working" ? "working" : status === "waiting" ? "waiting" : "idle";
}

/** Log category of a server event; `names` holds the agent ids, so anything else from a non-system sender is a person. */
function logKind(e: BuildEvent, names: Map<string, string>): LogEntry["kind"] {
  if (e.kind === "feedback" || e.kind === "decision") return "antwort";
  if (e.kind === "confirm" || e.kind === "approval") return "freigabe";
  // A person created, changed or (re)assigned a ticket.
  if (e.kind === "task" && e.from !== "system" && !names.has(e.from)) return "zuweisung";
  return "agent";
}

function eventToLog(e: BuildEvent, names: Map<string, string>): LogEntry {
  const agentName = names.get(e.from);
  const entry: LogEntry = {
    id: e.id,
    at: e.at,
    who: agentName ?? (e.from === "system" ? "System" : e.from),
    text: e.text,
    kind: logKind(e, names),
    event: e.kind,
  };
  if (e.ticketId) entry.ticketId = e.ticketId;
  if (agentName && e.to) {
    entry.from = e.from;
    entry.to = e.to === "team" ? "human" : e.to;
  }
  return entry;
}

/**
 * The `Project` the workspace tabs render: everything from the server state (same ids as on the
 * server), plus the parts only this browser keeps. Pure, so it can run on every state change.
 */
export function toProject(state: BuildState, brain: BrainFile[], local: LocalProject): Project {
  const names = new Map(state.team.map((a) => [a.id, a.name]));
  const content = new Map(brain.map((b) => [b.path, b.content]));
  const present = new Set(state.present);

  const agents: Agent[] = state.team.map((a) => ({
    id: a.id,
    role: a.role,
    name: a.name,
    avatar: a.avatar,
    status: agentStatus(a.status),
    ticketId: a.ticketId,
    step: a.step,
    files: a.files ?? [],
  }));

  const tickets: Ticket[] = state.tasks.map((t) => ({
    id: t.id,
    key: t.key,
    title: t.title,
    description: t.description,
    role: t.role,
    priority: t.priority,
    status: t.status,
    assignee: t.agentId ? { kind: "agent", id: t.agentId } : undefined,
    createdBy: t.createdBy,
    dependsOn: t.dependsOn,
    report: t.report,
    iteration: t.iteration,
  }));

  const questions: Question[] = state.decisions.map((d) => ({
    id: d.id,
    ticketId: d.ticketId ?? "",
    agentId: d.agentId,
    text: d.text,
    options: d.options,
    answer: d.answer,
  }));

  const docs: BrainDoc[] = state.brain.map((b) => ({
    id: b.path,
    title: b.title,
    content: content.get(b.path) ?? "",
    path: b.path,
    kind: b.kind,
    decision: b.kind === "decision",
    // Origin comes from the server, so every member sees the same.
    source: b.source,
  }));

  const members: Member[] = state.members.map((m) => ({
    id: m.id,
    name: m.name,
    color: memberColor(m.name),
    avatar: m.avatar,
    role: m.role,
    online: present.has(m.id),
  }));

  return {
    id: state.projectId,
    name: state.name,
    client: state.client,
    description: state.description,
    createdAt: state.createdAt,
    brain: docs,
    agents,
    members,
    tickets,
    questions,
    log: state.events.map((e) => eventToLog(e, names)),
    customer: local.customer,
    customerContacts: local.customerContacts,
    demo: local.demo,
  };
}
