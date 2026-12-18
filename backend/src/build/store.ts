import type { ProjectCreate, TeamMemberInput } from "../../../shared/api";
import type {
  BrainEntry,
  BrainFile,
  BuildAgent,
  BuildDecision,
  BuildEvent,
  BuildMember,
  BuildPhase,
  BuildState,
  BuildTask,
  TicketStatus,
} from "../../../shared/build";
import { LIMITS } from "../config/limits";
import type { Storage } from "../storage/storage";
import { MAX_SITE_FILES } from "./parse";
import { PROMPT_DOC_CHARS } from "./prompt";

const PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/;
/** Knowledge documents: one optional folder, lower-case slug names, markdown only. */
const BRAIN_PATH = /^[a-z0-9][a-z0-9_-]{0,79}(\/[a-z0-9][a-z0-9_-]{0,79})?\.md$/;
/** Folders of records that nobody may change or delete through the API (approvals, decisions). */
export const PROTECTED_BRAIN_FOLDERS = ["freigaben/", "beschluesse/"];
const MAX_EVENTS = 400;
const SAVE_DELAY_MS = 300;
const MAX_TEAM = 8;
export const MAX_CONTEXT_DOCS = 40;
export const MAX_DOC_CHARS = 400_000;

export const SCRIPTED_LABEL = "Demo-Lauf (ohne KI-Schlüssel)";

/** Used when a project is created without a team; the runner replaces the names with the ones from the role files. */
export const STANDARD_TEAM: TeamMemberInput[] = [
  { role: "pm", name: "Paula" },
  { role: "frontend", name: "Felix" },
  { role: "backend", name: "Bernd" },
  { role: "qa", name: "Clara" },
];

export function isProjectId(id: string): boolean {
  return PROJECT_ID.test(id);
}

export function isBrainPath(path: string): boolean {
  return BRAIN_PATH.test(path);
}

/** Approval and decision records: written once by the server, never changed through the API. */
export function isProtectedBrainPath(path: string): boolean {
  return PROTECTED_BRAIN_FOLDERS.some((f) => path.startsWith(f));
}

export const uid = (): string => Math.random().toString(36).slice(2, 10);

export function slugify(text: string, fallback = "notiz"): string {
  const s = text
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return s || fallback;
}

/** An event with id and time, ready to append. */
export function event(kind: BuildEvent["kind"], from: string, text: string, extra: Partial<Pick<BuildEvent, "to" | "ticketId">> = {}): BuildEvent {
  return { id: uid(), at: Date.now(), kind, from, text: text.slice(0, 1000), ...extra };
}

/** Display names of user ids, in the order given; unknown ids are left out. */
export function memberNames(state: BuildState, ids: string[]): string[] {
  return ids.map((id) => state.members.find((m) => m.id === id)?.name).filter((n): n is string => !!n);
}

/**
 * A release on record: who, what, when. Kept in project.json next to the state and never trimmed
 * (unlike the event log). Not part of the shared BuildState; clients see approvals as events of
 * kind "approval" and, for versions, as documents under freigaben/.
 */
export interface ApprovalRecord {
  id: string;
  at: number;
  /** version: every member confirmed a version; release: a person signed something off (POST …/approvals) */
  kind: "version" | "release";
  /** User ids and the names they had at that moment */
  by: { id: string; name: string }[];
  what: string;
  iteration: number;
}

export interface AiInfo {
  mode: "live" | "scripted";
  label: string;
}

type Listener = (state: BuildState) => void;

const PHASES: BuildPhase[] = ["planning", "setup", "building", "review", "approved"];
const STATUSES: TicketStatus[] = ["backlog", "doing", "qa", "review", "done"];

/**
 * Fills fields that projects stored by an older server version do not have yet, so loading
 * never crashes on an old project.json.
 */
function migrate(raw: Partial<BuildState> & Record<string, unknown>, id: string): BuildState {
  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []) as (Omit<Partial<BuildTask>, "status"> & { status?: string })[];
  const members: BuildMember[] = Array.isArray(raw.members) ? raw.members : [];
  return {
    projectId: id,
    name: typeof raw.name === "string" ? raw.name : "Projekt",
    client: typeof raw.client === "string" ? raw.client : "",
    description: typeof raw.description === "string" ? raw.description : "",
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    phase: PHASES.includes(raw.phase as BuildPhase) ? (raw.phase as BuildPhase) : "setup",
    iteration: typeof raw.iteration === "number" ? raw.iteration : 0,
    members,
    team: (Array.isArray(raw.team) ? raw.team : []).map((a) => ({ ...a, files: Array.isArray(a.files) ? a.files : [] })),
    uploads: Array.isArray(raw.uploads) ? raw.uploads : [],
    brain: (Array.isArray(raw.brain) ? raw.brain : []).map((b) => ({ ...b, kind: b.kind ?? "agent" })),
    tasks: tasks.map((t, i) => ({
      id: t.id ?? uid(),
      key: t.key ?? `T-${i + 1}`,
      title: t.title ?? "Ticket",
      description: t.description ?? "",
      role: t.role ?? "frontend",
      priority: t.priority ?? "mittel",
      // Old servers had todo/doing/done.
      status: STATUSES.includes(t.status as TicketStatus) ? (t.status as TicketStatus) : t.status === "todo" ? "backlog" : "done",
      agentId: t.agentId,
      createdBy: t.createdBy ?? "pm",
      dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
      report: t.report,
      iteration: t.iteration ?? 1,
    })),
    decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
    events: Array.isArray(raw.events) ? raw.events : [],
    site: raw.site ?? null,
    feedback: Array.isArray(raw.feedback) ? raw.feedback : [],
    questions: Array.isArray(raw.questions) ? raw.questions : [],
    // Older servers stored names here; only user ids of members count now.
    confirmed: Array.isArray(raw.confirmed) ? raw.confirmed.filter((c): c is string => typeof c === "string" && members.some((m) => m.id === c)) : [],
    present: [],
    ai: "scripted",
    aiLabel: "",
    error: typeof raw.error === "string" ? raw.error : undefined,
  };
}

/** The iteration that is being planned or built right now (tickets of a new project belong to 1). */
export function currentIteration(state: BuildState): number {
  return Math.max(1, state.iteration);
}

export function openDecisions(state: BuildState): BuildDecision[] {
  return state.decisions.filter((d) => !d.answer);
}

/** Content as it comes back from a brain file: heading removed, line endings normalized. */
function normalizeDoc(content: string): string {
  return content.replace(/\r\n/g, "\n").trim();
}

/**
 * All project state of all projects. Held in memory while a project is in use and written through
 * to storage at projects/<id>/project.json, so a restart or deploy picks up where it was.
 * Knowledge documents live under projects/<id>/brain/, the built site under projects/<id>/site/.
 */
export class ProjectStore {
  private readonly states = new Map<string, BuildState>();
  private readonly approvalLog = new Map<string, ApprovalRecord[]>();
  private readonly loading = new Map<string, Promise<BuildState | null>>();
  private readonly listeners = new Map<string, Set<Listener>>();
  /** connection id → user id, per project */
  private readonly present = new Map<string, Map<string, string>>();
  private readonly saveTimers = new Map<string, NodeJS.Timeout>();
  /** Per project: the last write of project.json, so writes never overlap and the newest state lands last. */
  private readonly saveChains = new Map<string, Promise<void>>();
  /** Per project: requests that read, check and change the state run one after another. */
  private readonly locks = new Map<string, Promise<void>>();
  /** Per project: brain documents cut to the size a prompt uses, so an agent turn does not read every file again. */
  private readonly promptCache = new Map<string, Map<string, string>>();

  /** Which endpoint the agents use. The runner sets this when it is created. */
  describeAi: () => AiInfo;
  /** Team of a project created without one. The runner sets the names from the role files. */
  standardTeam: TeamMemberInput[] = STANDARD_TEAM;

  constructor(
    readonly storage: Storage,
    aiMode?: () => "live" | "scripted",
  ) {
    this.describeAi = () => {
      const mode = aiMode?.() ?? "scripted";
      return { mode, label: mode === "live" ? "KI" : SCRIPTED_LABEL };
    };
  }

  prefix(id: string): string {
    return `projects/${id}/`;
  }

  /** Current state, or null when the project does not exist. */
  async get(id: string): Promise<BuildState | null> {
    const cached = this.states.get(id);
    if (cached) return cached;
    let pending = this.loading.get(id);
    if (!pending) {
      pending = this.load(id).finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  private async load(id: string): Promise<BuildState | null> {
    const raw = await this.storage.get(`${this.prefix(id)}project.json`);
    if (!raw) return null;
    const parsed = JSON.parse(raw.toString("utf8")) as Partial<BuildState> & Record<string, unknown>;
    let state = migrate(parsed, id);
    state = this.recover(state);
    // Another request may have created or loaded it meanwhile.
    const existing = this.states.get(id);
    if (existing) return existing;
    this.approvalLog.set(id, Array.isArray(parsed.approvals) ? (parsed.approvals as ApprovalRecord[]) : []);
    this.states.set(id, state);
    return state;
  }

  /**
   * No run survives a restart. A project that was being planned or built is put back into
   * "setup", where people can act: "Start" continues the open tickets, or lets the PM plan
   * again when the interrupted planning left no tickets. A question whose answer was being
   * written gets a note instead, so it does not block new questions forever.
   */
  private recover(loaded: BuildState): BuildState {
    const state: BuildState = loaded.questions.some((q) => !q.answer)
      ? {
          ...loaded,
          questions: loaded.questions.map((q) => (q.answer ? q : { ...q, answer: "Die Antwort wurde durch einen Neustart des Servers unterbrochen. Bitte die Frage noch einmal stellen." })),
        }
      : loaded;
    if (state.phase !== "planning" && state.phase !== "building") return state;
    const cur = currentIteration(state);
    const planning = state.phase === "planning";
    return {
      ...state,
      phase: "setup",
      team: state.team.map((a) => ({ ...a, status: "idle", step: undefined, ticketId: undefined })),
      // An unfinished plan is dropped completely, so a new plan does not duplicate it.
      tasks: planning
        ? state.tasks.filter((t) => !(t.iteration === cur && t.createdBy === "pm" && t.status === "backlog"))
        : state.tasks.map((t) => (t.status === "doing" || t.status === "qa" ? { ...t, status: "backlog" } : t)),
      decisions: planning ? state.decisions.filter((d) => d.answer) : state.decisions,
      error: planning
        ? "Die Planung wurde durch einen Neustart des Servers unterbrochen. „Start“ lässt den PM-Agenten neu planen."
        : "Der Lauf wurde durch einen Neustart des Servers unterbrochen. „Start“ setzt ihn mit den offenen Tickets fort.",
      events: [...state.events, event("system", "system", "Der Server wurde neu gestartet, der laufende Schritt wurde abgebrochen.")],
    };
  }

  /** The loaded state, without touching storage. The project must be loaded. */
  peek(id: string): BuildState {
    const state = this.states.get(id);
    if (!state) throw new Error(`project ${id} is not loaded`);
    return state;
  }

  /**
   * Runs `fn` after every earlier `exclusive` call of the same project has finished. API requests
   * that read the state, decide and then await storage before they commit use this, so two of them
   * never decide on the same old state.
   */
  exclusive<T>(id: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const run = prev.then(() => fn());
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.locks.set(id, tail);
    void tail.then(() => {
      if (this.locks.get(id) === tail) this.locks.delete(id);
    });
    return run;
  }

  /**
   * Creates a project: the creator is its owner, every context document goes into the knowledge
   * base, and the PM agent can start planning (phase "planning").
   */
  async create(id: string, input: ProjectCreate, owner: BuildMember): Promise<BuildState> {
    if (!isProjectId(id)) throw new Error(`invalid project id: ${id}`);
    if (await this.get(id)) throw new Error(`project ${id} exists`);
    const now = Date.now();

    const teamInput = input.team.length > 0 ? input.team.slice(0, MAX_TEAM) : this.standardTeam;
    const ids = new Set<string>();
    const team: BuildAgent[] = teamInput.map((t) => {
      let agentId = t.id && /^[a-zA-Z0-9_-]{1,40}$/.test(t.id) && !ids.has(t.id) ? t.id : uid();
      while (ids.has(agentId)) agentId = uid();
      ids.add(agentId);
      return { id: agentId, role: t.role, name: t.name, avatar: t.avatar, status: "idle", files: [] };
    });
    // Planning needs a PM; a team without one gets the standard PM.
    if (!team.some((a) => a.role === "pm")) {
      const pm = this.standardTeam.find((t) => t.role === "pm") ?? STANDARD_TEAM[0]!;
      team.unshift({ id: uid(), role: "pm", name: pm.name, avatar: pm.avatar, status: "idle", files: [] });
    }

    const brain: BrainEntry[] = [];
    const docs: { path: string; title: string; content: string }[] = [];
    const add = (title: string, content: string, source?: string) => {
      const base = slugify(title, "kontext");
      let path = `kontext/${base}.md`;
      for (let n = 2; brain.some((b) => b.path === path); n++) path = `kontext/${base}-${n}.md`;
      brain.push(source ? { path, title, kind: "context", source, updatedAt: now } : { path, title, kind: "context", updatedAt: now });
      docs.push({ path, title, content });
    };
    add(
      "Projektbeschreibung",
      `**Projekt:** ${input.name}\n**Kunde:** ${input.client || "–"}\n\n${input.description || "Keine Beschreibung angegeben."}`,
    );
    for (const doc of input.context.slice(0, MAX_CONTEXT_DOCS)) {
      const title = doc.title.trim().slice(0, 120) || "Kontext";
      const source = doc.source && doc.source !== "Text" ? `_Quelle: ${doc.source}_\n\n` : "";
      add(title, source + doc.content.slice(0, MAX_DOC_CHARS), doc.source?.trim().slice(0, 40) || undefined);
    }
    for (const d of docs) await this.writeBrainFile(id, d.path, d.title, d.content);

    const state: BuildState = {
      projectId: id,
      name: input.name,
      client: input.client,
      description: input.description,
      createdAt: now,
      phase: "planning",
      iteration: 0,
      members: [{ ...owner, role: "owner", joinedAt: owner.joinedAt || now }],
      team,
      uploads: [],
      brain,
      tasks: [],
      decisions: [],
      events: [
        event("system", "system", `${owner.name} hat das Projekt angelegt (${docs.length} Dokument(e) im Second Brain).`),
      ],
      site: null,
      feedback: [],
      questions: [],
      confirmed: [],
      present: [],
      ai: "scripted",
      aiLabel: "",
    };
    this.states.set(id, state);
    this.approvalLog.set(id, []);
    try {
      await this.persist(id);
    } catch (err) {
      this.states.delete(id);
      this.approvalLog.delete(id);
      throw err;
    }
    this.notify(id);
    return state;
  }

  /**
   * Adds a person to the project. Calling it again for a member changes nothing. Someone who joins
   * during a review has to confirm as well: the round needs every member.
   */
  async addMember(id: string, member: BuildMember): Promise<BuildState> {
    const state = await this.get(id);
    if (!state) throw new Error(`project ${id} not found`);
    if (state.members.some((m) => m.id === member.id)) return state;
    return this.mutate(id, (s) =>
      s.members.some((m) => m.id === member.id)
        ? s
        : {
            ...s,
            members: [...s.members, { ...member, joinedAt: member.joinedAt || Date.now() }],
            events: [...s.events, event("system", "system", `${member.name} ist dem Projekt beigetreten.`)],
          },
    );
  }

  /**
   * Applies a profile change to the member entry (idempotent, no-op for non-members). Presence and
   * confirmations hold user ids, so a new name changes nothing else.
   */
  async updateMember(id: string, userId: string, patch: { name?: string; avatar?: number }): Promise<void> {
    const state = await this.get(id);
    const member = state?.members.find((m) => m.id === userId);
    if (!state || !member) return;
    const name = patch.name ?? member.name;
    const avatar = "avatar" in patch ? patch.avatar : member.avatar;
    if (name === member.name && avatar === member.avatar) return;
    this.mutate(id, (s) => ({
      ...s,
      members: s.members.map((m) => {
        if (m.id !== userId) return m;
        const next = { ...m, name };
        if (avatar === undefined) delete next.avatar;
        else next.avatar = avatar;
        return next;
      }),
    }));
  }

  /**
   * Applies a change, stores it and tells every connected client. The project must be loaded.
   * `fn` may throw (e.g. an HttpError after a last check); then nothing changes.
   */
  mutate(id: string, fn: (state: BuildState) => BuildState): BuildState {
    const current = this.states.get(id);
    if (!current) throw new Error(`project ${id} is not loaded`);
    const next = fn(current);
    if (next === current) return current;
    if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
    this.states.set(id, next);
    this.scheduleSave(id);
    this.notify(id);
    return next;
  }

  addEvent(id: string, kind: BuildEvent["kind"], from: string, text: string, extra: Partial<Pick<BuildEvent, "to" | "ticketId">> = {}): void {
    this.mutate(id, (s) => ({ ...s, events: [...s.events, event(kind, from, text, extra)] }));
  }

  // ---------- approvals (never trimmed) ----------

  /** Every approval of the project, oldest first. */
  approvals(id: string): ApprovalRecord[] {
    return [...(this.approvalLog.get(id) ?? [])];
  }

  /**
   * Puts an approval on record together with its state change (`fn`, e.g. the phase and the event)
   * and waits until both are in storage. The project must be loaded.
   */
  async recordApproval(id: string, record: Omit<ApprovalRecord, "id" | "at">, fn: (state: BuildState, at: number) => BuildState): Promise<ApprovalRecord> {
    const full: ApprovalRecord = { ...record, id: uid(), at: Date.now() };
    this.mutate(id, (s) => fn(s, full.at));
    this.approvalLog.set(id, [...(this.approvalLog.get(id) ?? []), full]);
    await this.persist(id);
    return full;
  }

  // ---------- clients ----------

  /** What clients see: the stored state plus who is connected and which AI runs. */
  view(state: BuildState): BuildState {
    const ai = this.describeAi();
    return { ...state, present: this.presentIds(state.projectId), ai: ai.mode, aiLabel: ai.label };
  }

  /** User ids with at least one open stream. */
  presentIds(id: string): string[] {
    return [...new Set(this.present.get(id)?.values() ?? [])];
  }

  subscribe(id: string, connectionId: string, userId: string, listener: Listener): () => void {
    let set = this.listeners.get(id);
    if (!set) this.listeners.set(id, (set = new Set()));
    set.add(listener);
    let people = this.present.get(id);
    if (!people) this.present.set(id, (people = new Map()));
    people.set(connectionId, userId);
    this.notify(id);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      set.delete(listener);
      people.delete(connectionId);
      if (people.size === 0 && this.present.get(id) === people) this.present.delete(id);
      if (set.size === 0 && this.listeners.get(id) === set) this.listeners.delete(id);
      this.notify(id);
    };
  }

  private notify(id: string): void {
    const state = this.states.get(id);
    const set = this.listeners.get(id);
    if (!state || !set) return;
    const view = this.view(state);
    for (const listener of [...set]) {
      try {
        listener(view);
      } catch (err) {
        console.error(`[${id}] listener failed:`, (err as Error).message);
      }
    }
  }

  // ---------- saving ----------

  private scheduleSave(id: string): void {
    if (this.saveTimers.has(id)) return;
    this.saveTimers.set(
      id,
      setTimeout(() => {
        this.saveTimers.delete(id);
        this.save(id).catch((err) => console.error(`[${id}] could not save project:`, (err as Error).message));
      }, SAVE_DELAY_MS),
    );
  }

  /** Queues a write of the state as it is when the write starts; writes of one project never overlap. */
  private save(id: string): Promise<void> {
    const prev = this.saveChains.get(id) ?? Promise.resolve();
    const run = prev.then(() => this.write(id));
    const tail = run.catch(() => undefined);
    this.saveChains.set(id, tail);
    void tail.then(() => {
      if (this.saveChains.get(id) === tail) this.saveChains.delete(id);
    });
    return run;
  }

  private async write(id: string): Promise<void> {
    const state = this.states.get(id);
    if (!state) return;
    const { present: _present, ai: _ai, aiLabel: _label, ...stored } = state;
    await this.storage.put(`${this.prefix(id)}project.json`, JSON.stringify({ ...stored, approvals: this.approvalLog.get(id) ?? [] }, null, 2));
  }

  /**
   * Writes the current state now and waits for it; throws when storage fails. Used where a change
   * must survive a crash before anything else happens (answered decisions, approvals).
   */
  async persist(id: string): Promise<void> {
    const timer = this.saveTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.saveTimers.delete(id);
    }
    await this.save(id);
  }

  /** Writes everything that is still waiting, e.g. before the process exits. */
  async flush(): Promise<void> {
    for (const [id, timer] of [...this.saveTimers]) {
      clearTimeout(timer);
      this.saveTimers.delete(id);
      await this.save(id).catch((err) => console.error(`[${id}] could not save project:`, (err as Error).message));
    }
    await Promise.all([...this.saveChains.values()]);
  }

  // ---------- knowledge base (brain/) ----------

  private brainKey(id: string, path: string): string {
    return `${this.prefix(id)}brain/${path}`;
  }

  private async writeBrainFile(id: string, path: string, title: string, content: string): Promise<void> {
    const cache = this.promptCache.get(id);
    cache?.delete(path);
    await this.storage.put(this.brainKey(id, path), `# ${title}\n\n${content.trim()}\n`);
    cache?.set(path, normalizeDoc(content).slice(0, PROMPT_DOC_CHARS + 1));
  }

  /** A free path below `folder` for a new document with this title. */
  brainPathFor(state: BuildState, folder: string, title: string, fallback?: string): string {
    const base = slugify(title, fallback);
    let path = `${folder}/${base}.md`;
    for (let n = 2; state.brain.some((b) => b.path === path); n++) path = `${folder}/${base}-${n}.md`;
    return path;
  }

  /** Creates or replaces a knowledge document. The project must be loaded. */
  async putBrain(id: string, file: BrainFile): Promise<void> {
    if (!isBrainPath(file.path)) throw new Error(`invalid brain path: ${file.path}`);
    await this.writeBrainFile(id, file.path, file.title, file.content);
    this.mutate(id, (s) => {
      const entry: BrainEntry = { path: file.path, title: file.title, kind: file.kind, updatedAt: Date.now() };
      if (file.source) entry.source = file.source;
      const exists = s.brain.some((b) => b.path === file.path);
      return { ...s, brain: exists ? s.brain.map((b) => (b.path === file.path ? entry : b)) : [...s.brain, entry] };
    });
  }

  async removeBrain(id: string, path: string): Promise<void> {
    if (!isBrainPath(path)) throw new Error(`invalid brain path: ${path}`);
    await this.storage.remove(this.brainKey(id, path));
    this.promptCache.get(id)?.delete(path);
    this.mutate(id, (s) => ({ ...s, brain: s.brain.filter((b) => b.path !== path) }));
  }

  /** The knowledge base with full content, in the order of the index (GET …/brain). */
  async readBrain(id: string): Promise<BrainFile[]> {
    const state = await this.get(id);
    const out: BrainFile[] = [];
    for (const entry of state?.brain ?? []) {
      const data = await this.storage.get(this.brainKey(id, entry.path));
      if (!data) continue;
      const text = data.toString("utf8").replace(/\r\n/g, "\n");
      out.push({ ...entry, content: text.replace(/^#\s+.+\n+/, "").trimEnd() });
    }
    return out;
  }

  /**
   * The knowledge base for agent prompts: every document, cut to a bit more than a prompt uses
   * (so the prompt still marks it as shortened). Read from storage once, then kept in memory and
   * updated on every write.
   */
  async brainForPrompt(id: string): Promise<BrainFile[]> {
    const state = await this.get(id);
    let cache = this.promptCache.get(id);
    if (!cache) this.promptCache.set(id, (cache = new Map()));
    const out: BrainFile[] = [];
    for (const entry of state?.brain ?? []) {
      let content = cache.get(entry.path);
      if (content === undefined) {
        const data = await this.storage.get(this.brainKey(id, entry.path));
        if (!data) continue;
        const text = normalizeDoc(data.toString("utf8").replace(/\r\n/g, "\n").replace(/^#\s+.+\n+/, "")).slice(0, PROMPT_DOC_CHARS + 1);
        // A write that finished meanwhile already put the newer content in.
        if (!cache.has(entry.path)) cache.set(entry.path, text);
        content = cache.get(entry.path)!;
      }
      out.push({ ...entry, content });
    }
    return out;
  }

  /**
   * An upload is kept as a raw file and becomes a context document in the knowledge base.
   * The same title replaces its own document; a different file whose name gives the same slug
   * gets its own path instead of overwriting another one. Callers serialize per project.
   */
  async putUpload(id: string, name: string, content: string, by: string): Promise<void> {
    const title = name.replace(/\.(md|txt|markdown)$/i, "");
    const state = this.peek(id);
    const existing = state.brain.find((b) => b.path.startsWith("uploads/") && b.source === "Upload" && b.title === title);
    const path = existing?.path ?? this.brainPathFor(state, "uploads", title, "upload");
    await this.storage.put(`${this.prefix(id)}uploads/${name}`, content);
    await this.putBrain(id, { path, title, kind: "context", source: "Upload", content });
    this.mutate(id, (s) => ({
      ...s,
      uploads: [...s.uploads.filter((u) => u.name !== name), { id: uid(), name, size: Buffer.byteLength(content), by, at: Date.now() }],
    }));
  }

  // ---------- built site (site/, history/) ----------

  siteKey(id: string, path: string): string {
    return `${this.prefix(id)}site/${path}`;
  }

  async readSite(id: string): Promise<{ path: string; content: string }[]> {
    const state = await this.get(id);
    const out: { path: string; content: string }[] = [];
    for (const path of state?.site?.files ?? []) {
      const data = await this.storage.get(this.siteKey(id, path));
      if (data) out.push({ path, content: data.toString("utf8") });
    }
    return out;
  }

  /**
   * Writes site files and bumps the version, which makes every open preview reload.
   * Returns the paths actually written: new files beyond the per-site limit are skipped.
   */
  async writeSite(id: string, files: { path: string; content: string }[]): Promise<string[]> {
    const known = new Set(this.peek(id).site?.files ?? []);
    const accepted = files.filter((f) => {
      if (known.has(f.path)) return true;
      if (known.size >= MAX_SITE_FILES) return false;
      known.add(f.path);
      return true;
    });
    if (accepted.length === 0) return [];
    for (const f of accepted) await this.storage.put(this.siteKey(id, f.path), f.content);
    this.mutate(id, (s) => ({
      ...s,
      site: {
        version: (s.site?.version ?? 0) + 1,
        files: [...new Set([...(s.site?.files ?? []), ...accepted.map((f) => f.path)])].sort(),
        updatedAt: Date.now(),
      },
    }));
    return accepted.map((f) => f.path);
  }

  /** Keeps a copy of the finished iteration under history/v<n>/; only the newest versions are kept. */
  async snapshotSite(id: string, iteration: number): Promise<void> {
    const history = `${this.prefix(id)}history/`;
    for (const f of await this.readSite(id)) {
      await this.storage.put(`${history}v${iteration}/${f.path}`, f.content);
    }
    const oldest = iteration - LIMITS.historyVersions;
    if (oldest < 1) return;
    const versions = new Set<number>();
    for (const key of await this.storage.list(history)) {
      const n = Number(/^v(\d+)\//.exec(key)?.[1] ?? NaN);
      if (Number.isInteger(n) && n <= oldest) versions.add(n);
    }
    for (const n of versions) await this.storage.remove(`${history}v${n}`);
  }
}
