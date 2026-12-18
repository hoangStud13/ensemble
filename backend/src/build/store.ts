import type { BrainFile, BuildEvent, BuildInit, BuildState } from "../../../shared/build";
import type { Storage } from "../storage/storage";

const PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_EVENTS = 400;
const SAVE_DELAY_MS = 300;

export function isProjectId(id: string): boolean {
  return PROJECT_ID.test(id);
}

export const uid = (): string => Math.random().toString(36).slice(2, 10);

type Listener = (state: BuildState) => void;

/**
 * All build state of all projects. Held in memory while a project is in use and written through
 * to storage at projects/<id>/project.json, so a restart or deploy picks up where it was.
 */
export class ProjectStore {
  private readonly states = new Map<string, BuildState>();
  private readonly loading = new Map<string, Promise<BuildState | null>>();
  private readonly listeners = new Map<string, Set<Listener>>();
  /** connection id → name, per project */
  private readonly present = new Map<string, Map<string, string>>();
  private readonly saveTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    readonly storage: Storage,
    private readonly aiMode: () => "live" | "scripted",
  ) {}

  prefix(id: string): string {
    return `projects/${id}/`;
  }

  /** Current state, or null when the project was never opened. */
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
    const state = JSON.parse(raw.toString("utf8")) as BuildState;
    // A run does not survive a restart: put the project back where people can act again.
    if (state.phase === "building") {
      state.phase = state.site ? "review" : "setup";
      state.team = state.team.map((a) => ({ ...a, status: "idle", step: undefined }));
      state.tasks = state.tasks.map((t) => (t.status === "doing" ? { ...t, status: "todo" } : t));
      state.error = "Der Lauf wurde durch einen Neustart des Servers unterbrochen.";
    }
    this.states.set(id, state);
    return state;
  }

  /** The loaded state, without touching storage. The project must be loaded. */
  peek(id: string): BuildState {
    const state = this.states.get(id);
    if (!state) throw new Error(`project ${id} is not loaded`);
    return state;
  }

  /** Creates the project on first contact; later calls only fill in what is still missing. */
  async init(id: string, init: BuildInit): Promise<BuildState> {
    const existing = await this.get(id);
    if (existing) {
      if (existing.phase === "setup" && existing.iteration === 0 && existing.team.length === 0 && init.team.length > 0) {
        return this.mutate(id, (s) => ({ ...s, team: init.team.map((a) => ({ ...a, status: "idle" as const })) }));
      }
      return existing;
    }
    const state: BuildState = {
      projectId: id,
      name: init.name,
      client: init.client,
      description: init.description,
      phase: "setup",
      iteration: 0,
      team: init.team.map((a) => ({ ...a, status: "idle" })),
      uploads: [],
      brain: [],
      tasks: [],
      events: [],
      site: null,
      feedback: [],
      questions: [],
      confirmed: [],
      present: [],
      ai: this.aiMode(),
    };
    this.states.set(id, state);
    this.scheduleSave(id);
    this.notify(id);
    return state;
  }

  /** Applies a change, stores it and tells every connected client. The project must exist. */
  mutate(id: string, fn: (state: BuildState) => BuildState): BuildState {
    const current = this.states.get(id);
    if (!current) throw new Error(`project ${id} is not loaded`);
    const next = fn(current);
    if (next.events.length > MAX_EVENTS) next.events = next.events.slice(-MAX_EVENTS);
    this.states.set(id, next);
    this.scheduleSave(id);
    this.notify(id);
    return next;
  }

  addEvent(id: string, event: Omit<BuildEvent, "id" | "at">): void {
    this.mutate(id, (s) => ({ ...s, events: [...s.events, { ...event, id: uid(), at: Date.now() }] }));
  }

  /** What clients see: the stored state plus who is connected right now. */
  view(state: BuildState): BuildState {
    const names = [...new Set(this.present.get(state.projectId)?.values() ?? [])];
    return { ...state, present: names, ai: this.aiMode() };
  }

  presentNames(id: string): string[] {
    return [...new Set(this.present.get(id)?.values() ?? [])];
  }

  subscribe(id: string, connectionId: string, name: string, listener: Listener): () => void {
    let set = this.listeners.get(id);
    if (!set) this.listeners.set(id, (set = new Set()));
    set.add(listener);
    let people = this.present.get(id);
    if (!people) this.present.set(id, (people = new Map()));
    people.set(connectionId, name);
    this.notify(id);
    return () => {
      set.delete(listener);
      people.delete(connectionId);
      this.notify(id);
    };
  }

  private notify(id: string): void {
    const state = this.states.get(id);
    const set = this.listeners.get(id);
    if (!state || !set) return;
    const view = this.view(state);
    for (const listener of set) listener(view);
  }

  private scheduleSave(id: string): void {
    if (this.saveTimers.has(id)) return;
    this.saveTimers.set(
      id,
      setTimeout(() => {
        this.saveTimers.delete(id);
        void this.save(id);
      }, SAVE_DELAY_MS),
    );
  }

  private async save(id: string): Promise<void> {
    const state = this.states.get(id);
    if (!state) return;
    try {
      await this.storage.put(`${this.prefix(id)}project.json`, JSON.stringify({ ...state, present: [] }, null, 2));
    } catch (err) {
      console.error(`[${id}] could not save project:`, (err as Error).message);
    }
  }

  /** Writes everything that is still waiting, e.g. before the process exits. */
  async flush(): Promise<void> {
    for (const [id, timer] of this.saveTimers) {
      clearTimeout(timer);
      this.saveTimers.delete(id);
      await this.save(id);
    }
  }

  // ---------- files below the project prefix ----------

  async putUpload(id: string, name: string, content: string): Promise<void> {
    await this.storage.put(`${this.prefix(id)}uploads/${name}`, content);
  }

  async readUploads(id: string): Promise<{ name: string; content: string }[]> {
    const state = await this.get(id);
    const out: { name: string; content: string }[] = [];
    for (const u of state?.uploads ?? []) {
      const data = await this.storage.get(`${this.prefix(id)}uploads/${u.name}`);
      if (data) out.push({ name: u.name, content: data.toString("utf8") });
    }
    return out;
  }

  async putBrain(id: string, file: BrainFile): Promise<void> {
    await this.storage.put(`${this.prefix(id)}brain/${file.path}`, `# ${file.title}\n\n${file.content.trim()}\n`);
    this.mutate(id, (s) => ({
      ...s,
      brain: [...s.brain.filter((b) => b.path !== file.path), { path: file.path, title: file.title }],
    }));
  }

  /** The knowledge base: everything under the project's brain/ prefix. */
  async readBrain(id: string): Promise<BrainFile[]> {
    const state = await this.get(id);
    const paths = await this.storage.list(`${this.prefix(id)}brain/`);
    const out: BrainFile[] = [];
    for (const path of paths) {
      const data = await this.storage.get(`${this.prefix(id)}brain/${path}`);
      if (!data) continue;
      const text = data.toString("utf8");
      const title = state?.brain.find((b) => b.path === path)?.title ?? /^#\s+(.+)$/m.exec(text)?.[1] ?? path;
      out.push({ path, title, content: text.replace(/^#\s+.+\n+/, "") });
    }
    return out;
  }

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

  /** Writes site files and bumps the version, which makes every open preview reload. */
  async writeSite(id: string, files: { path: string; content: string }[]): Promise<void> {
    if (files.length === 0) return;
    for (const f of files) await this.storage.put(this.siteKey(id, f.path), f.content);
    this.mutate(id, (s) => ({
      ...s,
      site: {
        version: (s.site?.version ?? 0) + 1,
        files: [...new Set([...(s.site?.files ?? []), ...files.map((f) => f.path)])].sort(),
        updatedAt: Date.now(),
      },
    }));
  }

  /** Keeps a copy of the finished iteration under history/v<n>/. */
  async snapshotSite(id: string, iteration: number): Promise<void> {
    for (const f of await this.readSite(id)) {
      await this.storage.put(`${this.prefix(id)}history/v${iteration}/${f.path}`, f.content);
    }
  }
}
