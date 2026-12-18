// Shared test helpers (not a test file itself: the runner only picks up *.test.ts).
import { createServer, request, type IncomingMessage } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { User } from "../../shared/api";
import type { BuildMember, BuildState, BuildTask } from "../../shared/build";
import type { Auth } from "../src/auth/types";
import { createBuildApi, type BuildApiOptions } from "../src/build/api";
import { loadRoles } from "../src/build/roles";
import { BuildRunner, type RunnerOptions } from "../src/build/runner";
import type { AiClient } from "../src/build/ai";
import { ProjectStore } from "../src/build/store";
import { HttpError } from "../src/http/errors";
import type { Storage } from "../src/storage/storage";

export const AGENTS = join(dirname(fileURLToPath(import.meta.url)), "..", "agents");

export class MemStorage implements Storage {
  readonly label = "Speicher";
  readonly data = new Map<string, Buffer>();
  readonly reads: string[] = [];
  async get(key: string) {
    this.reads.push(key);
    return this.data.get(key) ?? null;
  }
  async put(key: string, data: Buffer | string) {
    this.data.set(key, Buffer.from(data));
  }
  async list(prefix: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort();
  }
  async remove(prefix: string) {
    for (const k of [...this.data.keys()]) if (k === prefix || k.startsWith(prefix.replace(/\/?$/, "/"))) this.data.delete(k);
  }
}

export const users: Record<string, User> = {
  "tok-anna": { id: "u-anna", name: "Anna", email: "anna@example.com" },
  "tok-ben": { id: "u-ben", name: "Ben", email: "ben@example.com" },
  "tok-eve": { id: "u-eve", name: "Eve", email: "eve@example.com" },
};

export const member = (token: string, role: BuildMember["role"] = "member"): BuildMember => ({
  id: users[token]!.id,
  name: users[token]!.name,
  role,
  joinedAt: Date.now(),
});

/** Fake accounts: the token is the session id; only the Authorization header counts; `logout` ends a session. */
export function fakeAuth(): Auth & { logout(token: string): void } {
  const ended = new Set<string>();
  const listeners = new Set<(sessionId: string) => void>();
  const tokenOf = (req: IncomingMessage) => {
    const header = req.headers.authorization ?? "";
    return header.startsWith("Bearer ") ? header.slice(7) : "";
  };
  const auth = {
    async userFromRequest(req: IncomingMessage) {
      const token = tokenOf(req);
      return ended.has(token) ? null : (users[token] ?? null);
    },
    async requireUser(req: IncomingMessage, url: URL) {
      return (await auth.requireSession(req, url)).user;
    },
    async requireSession(req: IncomingMessage, _url: URL) {
      const token = tokenOf(req);
      const user = ended.has(token) ? undefined : users[token];
      if (!user) throw new HttpError(401, "Bitte anmelden.");
      return { user, sessionId: token };
    },
    async sessionValid(sessionId: string) {
      return sessionId in users && !ended.has(sessionId);
    },
    onSessionEnd(listener: (sessionId: string) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    logout(token: string) {
      ended.add(token);
      for (const l of listeners) l(token);
    },
  };
  return auth;
}

export interface TestApi {
  store: ProjectStore;
  runner: BuildRunner;
  storage: MemStorage;
  auth: ReturnType<typeof fakeAuth>;
  base: string;
  call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: any }>;
  close(): Promise<void>;
}

/** A store, a scripted (or fake AI) runner and the build API on an ephemeral port. */
export async function startApi(opts: { ai?: AiClient | null; runner?: RunnerOptions; api?: BuildApiOptions; storage?: MemStorage } = {}): Promise<TestApi> {
  const storage = opts.storage ?? new MemStorage();
  const store = new ProjectStore(storage);
  const runner = new BuildRunner(store, opts.ai ?? null, { paceMs: 0, thinkMs: 0, roles: loadRoles(AGENTS), ...opts.runner });
  const auth = fakeAuth();
  const handler = createBuildApi(store, runner, auth, opts.api);
  const server = createServer((req, res) => {
    if (!handler(req, res)) res.writeHead(404).end("not mine");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    store,
    runner,
    storage,
    auth,
    base,
    async call(method, path, token, body) {
      const res = await fetch(base + path, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      const isJson = (res.headers.get("content-type") ?? "").includes("json");
      return { status: res.status, body: isJson && text ? JSON.parse(text) : text };
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await store.flush();
    },
  };
}

/**
 * A POST whose headers go out now and whose body only when `send()` is called: the server has
 * already checked access and waits for the body, like two clicks whose bodies arrive late.
 */
export function delayedPost(base: string, path: string, token: string, body: unknown): { send(): void; done: Promise<{ status: number; body: any }> } {
  const data = JSON.stringify(body);
  const req = request(base + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
  });
  const done = new Promise<{ status: number; body: any }>((resolve, reject) => {
    req.on("error", reject);
    req.on("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") }));
    });
  });
  req.flushHeaders();
  return { send: () => req.end(data), done };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(store: ProjectStore, id: string, check: (s: BuildState) => boolean, what: string, allowError = false): Promise<BuildState> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const s = store.peek(id);
    if (check(s)) return s;
    if (s.error && !allowError) throw new Error(`run failed while waiting for ${what}: ${s.error}`);
    await sleep(5);
  }
  throw new Error(`timeout waiting for ${what}: phase ${store.peek(id).phase}`);
}

export const reviewTicket = (iteration = 1, id = "t1"): BuildTask => ({
  id,
  key: `REG-${id.slice(1)}`,
  title: "Startseite",
  description: "",
  role: "frontend",
  priority: "mittel",
  status: "review",
  createdBy: "pm",
  dependsOn: [],
  iteration,
});

/** A project of Anna (owner) and the other members, in review of version 1, without a running job. */
export async function reviewProject(store: ProjectStore, id: string, others: string[] = ["tok-ben"]): Promise<void> {
  await store.create(id, { name: "Regeln", client: "", description: "Test", context: [], team: [] }, member("tok-anna", "owner"));
  for (const t of others) await store.addMember(id, member(t));
  store.mutate(id, (s) => ({ ...s, phase: "review", iteration: 1, tasks: [reviewTicket()] }));
}
