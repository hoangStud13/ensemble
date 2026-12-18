// Client side of the build flow: one live connection per open project. The server owns the state
// (phase, team, tasks, agent conversation, built site, feedback); this file streams it in, offers
// the actions and mirrors it into the local project, so Board, Second Brain and Protokoll show it.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BrainFile, BuildEvent, BuildInit, BuildState } from "../../../shared/build";
import type { Agent, BrainDoc, LogEntry, Project, Ticket } from "./types";

export type BuildStatus = "connecting" | "online" | "offline";

interface Build {
  status: BuildStatus;
  /** null until the server answered */
  state: BuildState | null;
  /** Message of the last failed action, shown next to the controls */
  actionError: string | null;
  busy: boolean;
  /** Name of the person at this laptop */
  me: string;
  upload: (file: File) => Promise<void>;
  start: () => Promise<void>;
  sendFeedback: (text: string) => Promise<void>;
  ask: (text: string) => Promise<void>;
  confirm: () => Promise<void>;
}

const BuildContext = createContext<Build | null>(null);

export function useBuild(): Build {
  const build = useContext(BuildContext);
  if (!build) throw new Error("useBuild outside BuildProvider");
  return build;
}

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}`;

async function post(projectId: string, action: string, body: unknown): Promise<BuildState> {
  const res = await fetch(`${base(projectId)}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (BuildState & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? "Der Server ist nicht erreichbar.");
  return data;
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "notiz"
  );
}

/** Ids of everything mirrored from the server start with this, so local entries stay untouched. */
const MIRROR = "b-";

function eventToLog(e: BuildEvent, state: BuildState): LogEntry {
  const agent = state.team.find((a) => a.id === e.from);
  const who = agent?.name ?? (e.from === "system" ? "System" : e.from);
  const entry: LogEntry = {
    id: MIRROR + e.id,
    at: e.at,
    who,
    text: e.kind === "feedback" ? `Anmerkung von ${who}: ${e.text}` : e.text,
    kind: e.kind === "feedback" ? "antwort" : e.kind === "confirm" ? "freigabe" : "agent",
  };
  if (agent && e.to) {
    entry.from = e.from;
    entry.to = e.to === "team" ? "human" : e.to;
  }
  return entry;
}

/** Puts the server's build into the local project: team, tasks as tickets, conversation as log, notes as brain docs. */
export function mirrorBuild(p: Project, state: BuildState, brain: BrainFile[]): Project {
  if (state.iteration === 0) return p;

  const agents: Agent[] = state.team.map((a) => ({
    id: a.id,
    role: a.role,
    name: a.name,
    avatar: a.avatar ?? p.agents.find((x) => x.id === a.id)?.avatar,
    status: a.status === "working" ? "working" : "idle",
    step: a.step,
    ticketId: state.tasks.find((t) => t.agentId === a.id && t.status === "doing")?.id,
    files: a.status === "working" && a.role !== "pm" ? (state.site?.files ?? []) : [],
  }));

  const built: Ticket[] = state.tasks.map((t) => ({
    id: MIRROR + t.id,
    key: t.key,
    title: t.title,
    description: `Iteration ${t.iteration}`,
    role: t.role,
    priority: "mittel",
    // Finished work of the current version waits for the people's approval.
    status: t.status === "todo" ? "backlog" : t.status === "doing" ? "doing" : state.phase === "approved" || t.iteration < state.iteration ? "done" : "review",
    assignee: { kind: "agent", id: t.agentId },
    createdBy: "pm",
    dependsOn: [],
  }));
  const tickets = [...p.tickets.filter((t) => t.createdBy === "user"), ...built];
  const ticketIds = new Set(tickets.map((t) => t.id));

  const docs: BrainDoc[] = brain.map((b) => ({ id: MIRROR + b.path, title: b.title, content: b.content, path: `agenten/${b.path}` }));

  return {
    ...p,
    agents: agents.map((a) => ({ ...a, ticketId: a.ticketId ? MIRROR + a.ticketId : undefined })),
    tickets,
    questions: p.questions.filter((q) => ticketIds.has(q.ticketId)),
    log: [...p.log.filter((e) => !e.id.startsWith(MIRROR)), ...state.events.map((e) => eventToLog(e, state))],
    brain: [...p.brain.filter((d) => !d.id.startsWith(MIRROR)), ...docs],
  };
}

interface ProviderProps {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
  me: string;
  children: ReactNode;
}

export function BuildProvider({ project, update, me, children }: ProviderProps) {
  const [status, setStatus] = useState<BuildStatus>("connecting");
  const [state, setState] = useState<BuildState | null>(null);
  const [brain, setBrain] = useState<BrainFile[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const projectRef = useRef(project);
  projectRef.current = project;
  const updateRef = useRef(update);
  updateRef.current = update;
  const id = project.id;

  // Connect: tell the server who this project is (first laptop wins), then follow its state.
  useEffect(() => {
    let disposed = false;
    let source: EventSource | null = null;
    let retry: number | undefined;
    setState(null);
    setBrain([]);
    setStatus("connecting");

    const connect = async () => {
      const p = projectRef.current;
      const init: BuildInit = {
        name: p.name,
        client: p.client,
        description: p.description,
        team: p.agents.map((a) => ({ id: a.id, role: a.role, name: a.name, avatar: a.avatar })),
      };
      try {
        const first = await post(id, "init", init);
        if (disposed) return;
        setState(first);
        source = new EventSource(`${base(id)}/stream?name=${encodeURIComponent(me)}`);
        source.onopen = () => setStatus("online");
        source.onmessage = (ev) => setState(JSON.parse(String(ev.data)) as BuildState);
        source.onerror = () => {
          setStatus("offline");
          // The browser reconnects by itself unless the stream was refused; then start over.
          if (source?.readyState === EventSource.CLOSED && !disposed) retry = window.setTimeout(() => void connect(), 3000);
        };
      } catch {
        if (disposed) return;
        setStatus("offline");
        retry = window.setTimeout(() => void connect(), 3000);
      }
    };
    void connect();

    return () => {
      disposed = true;
      window.clearTimeout(retry);
      source?.close();
    };
  }, [id, me]);

  // Knowledge base: fetch again whenever the agents wrote a note.
  const brainKey = state?.brain.map((b) => b.path).join("|") ?? "";
  useEffect(() => {
    if (!brainKey) return;
    let stale = false;
    fetch(`${base(id)}/brain`)
      .then((r) => (r.ok ? (r.json() as Promise<BrainFile[]>) : []))
      .then((docs) => !stale && setBrain(docs))
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [id, brainKey]);

  useEffect(() => {
    if (state && state.projectId === id) updateRef.current((p) => mirrorBuild(p, state, brain));
  }, [state, brain, id]);

  const act = useCallback(async (run: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      await run();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const build = useMemo<Build>(
    () => ({
      status,
      state,
      actionError,
      busy,
      me,
      upload: (file) => act(async () => post(id, "uploads", { by: me, name: file.name, content: await file.text() })),
      start: () =>
        act(async () => {
          // What is already in the local Second Brain goes along as source material.
          const known = new Set(state?.uploads.map((u) => u.name));
          for (const doc of projectRef.current.brain) {
            if (doc.id.startsWith(MIRROR) || !doc.content.trim()) continue;
            const name = `${slug(doc.title)}.md`;
            if (known.has(name)) continue;
            known.add(name);
            await post(id, "uploads", { by: me, name, content: `# ${doc.title}\n\n${doc.content}`.slice(0, 380_000) });
          }
          await post(id, "start", { by: me });
        }),
      sendFeedback: (text) => act(() => post(id, "feedback", { by: me, text })),
      ask: (text) => act(() => post(id, "questions", { by: me, text })),
      confirm: () => act(() => post(id, "confirm", { by: me })),
    }),
    [status, state, actionError, busy, act, id, me],
  );

  return <BuildContext.Provider value={build}>{children}</BuildContext.Provider>;
}

/** The server drives agents and tickets once a build has started; the local simulation then stays off. */
export function isServerDriven(build: Build): boolean {
  return (build.state?.iteration ?? 0) > 0;
}

/**
 * A project that exists on the server but not on this laptop yet (someone shared the link):
 * builds the local entry from the server state. Returns null if the server does not know it either.
 */
export async function fetchSharedProject(projectId: string): Promise<Project | null> {
  const res = await fetch(`${base(projectId)}/state`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Der Server ist nicht erreichbar.");
  const state = (await res.json()) as BuildState;
  return {
    id: state.projectId,
    name: state.name,
    client: state.client,
    description: state.description,
    createdAt: Date.now(),
    sources: [],
    brain: [],
    agents: state.team.map((a) => ({ id: a.id, role: a.role, name: a.name, avatar: a.avatar, status: "idle", files: [] })),
    members: [],
    tickets: [],
    questions: [],
    log: [],
    customer: [],
  };
}
