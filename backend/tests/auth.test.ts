import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import type { ProjectCreate, ProjectSummary, Session, User } from "../../shared/api";
import type { BuildMember, BuildState } from "../../shared/build";
import { createAuthApi, type ProjectPort } from "../src/auth/api";
import { InviteService } from "../src/auth/invites";
import { AuthService } from "../src/auth/service";
import { HttpError } from "../src/http/errors";
import type { Storage } from "../src/storage/storage";

class MemoryStorage implements Storage {
  readonly label = "memory";
  readonly data = new Map<string, Buffer>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async put(key: string, value: Buffer | string) {
    this.data.set(key, Buffer.from(value));
  }
  async list(prefix: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort();
  }
  async remove(prefix: string) {
    for (const k of [...this.data.keys()]) if (k === prefix || k.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`)) this.data.delete(k);
  }
}

class FakeStore implements ProjectPort {
  readonly states = new Map<string, BuildState>();
  readonly created: { id: string; input: ProjectCreate; owner: BuildMember }[] = [];
  async get(id: string) {
    return this.states.get(id) ?? null;
  }
  view(state: BuildState) {
    return state;
  }
  async create(id: string, input: ProjectCreate, owner: BuildMember) {
    this.created.push({ id, input, owner });
    const state: BuildState = {
      projectId: id, name: input.name, client: input.client, description: input.description, createdAt: Date.now(),
      phase: "planning", iteration: 0, members: [owner], team: [], uploads: [], brain: [], tasks: [], decisions: [],
      events: [], site: null, feedback: [], questions: [], confirmed: [], present: [], ai: "scripted", aiLabel: "Demo-Lauf",
    };
    this.states.set(id, state);
    return state;
  }
  async addMember(id: string, member: BuildMember) {
    const state = this.states.get(id);
    if (!state) throw new Error("missing");
    if (!state.members.some((m) => m.id === member.id)) state.members = [...state.members, member];
    return state;
  }
  async updateMember(id: string, userId: string, patch: { name?: string; avatar?: number }) {
    const state = this.states.get(id);
    if (!state) return;
    state.members = state.members.map((m) => {
      if (m.id !== userId) return m;
      const next = { ...m };
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.avatar === undefined) delete next.avatar;
      else next.avatar = patch.avatar;
      return next;
    });
  }
}

describe("AuthService", () => {
  const storage = new MemoryStorage();
  const auth = new AuthService(storage);

  test("register, login, wrong password, duplicate email", async () => {
    const s = await auth.register({ name: "Anna", email: "Anna@Example.com", password: "geheim123" });
    assert.equal(s.user.email, "anna@example.com");
    assert.equal(s.user.name, "Anna");
    assert.ok(!("password" in s.user));
    assert.ok(s.token.length >= 40);

    // The stored files never contain the token or the plain password.
    const dump = [...storage.data.entries()].map(([k, v]) => k + v.toString()).join("\n");
    assert.ok(!dump.includes(s.token));
    assert.ok(!dump.includes("geheim123"));

    const login = await auth.login({ email: " ANNA@example.com ", password: "geheim123" });
    assert.equal(login.user.id, s.user.id);
    assert.notEqual(login.token, s.token);

    await assert.rejects(auth.login({ email: "anna@example.com", password: "falsch123" }), (e: HttpError) => e.status === 401);
    await assert.rejects(auth.login({ email: "niemand@example.com", password: "geheim123" }), (e: HttpError) => e.status === 401);
    await assert.rejects(auth.register({ name: "Anna 2", email: "ANNA@example.com", password: "geheim123" }), (e: HttpError) => e.status === 409);
    await assert.rejects(auth.register({ name: "Kurz", email: "kurz@example.com", password: "1234567" }), (e: HttpError) => e.status === 400);
    await assert.rejects(auth.register({ name: "", email: "x@example.com", password: "geheim123" }), (e: HttpError) => e.status === 400);
    await assert.rejects(auth.register({ name: "X", email: "keine-mail", password: "geheim123" }), (e: HttpError) => e.status === 400);
  });

  test("concurrent registration with the same email creates one account", async () => {
    const results = await Promise.allSettled([
      auth.register({ name: "A", email: "race@example.com", password: "geheim123" }),
      auth.register({ name: "B", email: "RACE@example.com", password: "geheim123" }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  });

  test("token maps to the user, logout ends the session, a fresh service reads from storage", async () => {
    const s = await auth.register({ name: "Ben", email: "ben@example.com", password: "geheim123" });
    assert.equal((await auth.userByToken(s.token))?.id, s.user.id);
    assert.equal(await auth.userByToken("x".repeat(43)), null);
    assert.equal(await auth.userByToken(null), null);

    const fresh = new AuthService(storage);
    assert.equal((await fresh.userByToken(s.token))?.name, "Ben");
    assert.equal((await fresh.login({ email: "ben@example.com", password: "geheim123" })).user.id, s.user.id);

    await auth.logout(s.token);
    assert.equal(await auth.userByToken(s.token), null);
    assert.equal(await new AuthService(storage).userByToken(s.token), null);
  });

  test("sessions expire", async () => {
    let now = 1_000;
    const timed = new AuthService(new MemoryStorage(), { sessionTtlMs: 100, now: () => now });
    const s = await timed.register({ name: "C", email: "c@example.com", password: "geheim123" });
    assert.ok(await timed.userByToken(s.token));
    now += 101;
    assert.equal(await timed.userByToken(s.token), null);
  });

  test("profile patch", async () => {
    const s = await auth.register({ name: "Dora", email: "dora@example.com", password: "geheim123" });
    const u = await auth.updateProfile(s.user.id, { name: "  Dora  M. ", avatar: 4711 });
    assert.deepEqual(u, { id: s.user.id, name: "Dora M.", email: "dora@example.com", avatar: 4711 });
    await assert.rejects(auth.updateProfile(s.user.id, { avatar: -1 }), (e: HttpError) => e.status === 400);
    await assert.rejects(auth.updateProfile(s.user.id, { name: " " }), (e: HttpError) => e.status === 400);
  });

  test("failed logins are throttled per address and email; a stranger cannot lock the owner out", async () => {
    const t = new AuthService(new MemoryStorage());
    await t.register({ name: "E", email: "e@example.com", password: "geheim123" });
    for (let i = 0; i < 8; i++) await assert.rejects(t.login({ email: "e@example.com", password: "falsch123" }, "10.0.0.66"), (e: HttpError) => e.status === 401);
    await assert.rejects(t.login({ email: "e@example.com", password: "geheim123" }, "10.0.0.66"), (e: HttpError) => e.status === 429);
    // The owner on another address still gets in.
    assert.equal((await t.login({ email: "e@example.com", password: "geheim123" }, "10.0.0.7")).user.name, "E");
  });

  test("a guess spread over many addresses hits the per-email ceiling", async () => {
    const t = new AuthService(new MemoryStorage());
    await t.register({ name: "F", email: "f@example.com", password: "geheim123" });
    for (let i = 0; i < 100; i++) await assert.rejects(t.login({ email: "f@example.com", password: "falsch123" }, `10.1.${i}.1`), (e: HttpError) => e.status === 401);
    await assert.rejects(t.login({ email: "f@example.com", password: "geheim123" }, "10.9.9.9"), (e: HttpError) => e.status === 429);
  });

  test("expired sessions are pruned from memory; logout tells listeners", async () => {
    let now = 1_000;
    const t = new AuthService(new MemoryStorage(), { sessionTtlMs: 100, now: () => now });
    const a = await t.register({ name: "G", email: "g@example.com", password: "geheim123" });
    const b = await t.login({ email: "g@example.com", password: "geheim123" });
    assert.equal(t.cachedSessions, 2);
    now += 101;
    assert.equal(t.pruneSessions(), 2);
    assert.equal(t.cachedSessions, 0);
    assert.equal(await t.userByToken(a.token), null);

    now += 1;
    const c = await t.login({ email: "g@example.com", password: "geheim123" });
    const ended: string[] = [];
    const off = t.onSessionEnd((sid) => ended.push(sid));
    const { sessionId } = await t.requireSession({ headers: { authorization: `Bearer ${c.token}` } } as never, new URL("http://x/"));
    assert.equal(await t.sessionValid(sessionId), true);
    await t.logout(c.token);
    assert.deepEqual(ended, [sessionId]);
    assert.equal(await t.sessionValid(sessionId), false);
    off();
    void b;
  });
});

describe("auth HTTP API", () => {
  const storage = new MemoryStorage();
  const auth = new AuthService(storage);
  const invites = new InviteService(storage);
  const store = new FakeStore();
  const planned: string[] = [];
  const handler = createAuthApi({ auth, invites, store, runner: { plan: (id) => planned.push(id) } });
  let server: Server;
  let base = "";

  before(async () => {
    server = createServer((req, res) => {
      if (!handler(req, res)) res.writeHead(418).end("not mine");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: res.status, data };
  };

  test("routes that are not ours fall through", async () => {
    assert.equal((await call("GET", "/api/projects/abc/state")).status, 418);
    assert.equal((await call("POST", "/api/projects/abc/start")).status, 418);
    assert.equal((await call("GET", "/sites/abc/index.html")).status, 418);
    assert.equal((await call("GET", "/health")).status, 418);
  });

  test("register, me, project, invite, join", async () => {
    const owner = (await call("POST", "/api/auth/register", { name: "Olga", email: "olga@example.com", password: "geheim123" })).data as Session;
    const guest = (await call("POST", "/api/auth/register", { name: "Gus", email: "gus@example.com", password: "geheim123" })).data as Session;
    assert.ok(owner.token && guest.token);

    assert.equal((await call("GET", "/api/auth/me")).status, 401);
    assert.equal(((await call("GET", "/api/auth/me", undefined, owner.token)).data as User).name, "Olga");
    const patched = await call("PATCH", "/api/auth/me", { avatar: 7 }, owner.token);
    assert.equal((patched.data as User).avatar, 7);

    const bad = await call("POST", "/api/projects", { name: "", description: "x", context: [], team: [] }, owner.token);
    assert.equal(bad.status, 400);
    assert.ok(typeof bad.data.error === "string");
    assert.equal((await call("POST", "/api/projects", { name: "X", description: "x", team: [{ role: "boss", name: "B" }] }, owner.token)).status, 400);
    assert.equal((await call("POST", "/api/projects", { name: "X", description: "x" })).status, 401);

    const created = await call(
      "POST",
      "/api/projects",
      {
        name: "Bistro Wien",
        client: "Frau Huber",
        description: "Reservierungsseite",
        context: [{ title: "Buchungsregel", content: "1–6 direkt", source: "Text" }, { title: "leer", content: "  " }],
        team: [{ role: "pm", name: "Paula" }, { role: "qa", name: "Quinn", id: "qa-1" }],
      },
      owner.token,
    );
    assert.equal(created.status, 201);
    const state = created.data as BuildState;
    assert.match(state.projectId, /^[a-zA-Z0-9_-]{16}$/);
    assert.deepEqual(planned, [state.projectId]);
    const sent = store.created[0];
    assert.equal(sent.owner.id, owner.user.id);
    assert.equal(sent.owner.role, "owner");
    assert.equal(sent.owner.avatar, 7);
    assert.equal(sent.input.context.length, 1);
    assert.equal(sent.input.team[1].id, "qa-1");
    assert.ok(sent.input.team[0].id);

    const list = (await call("GET", "/api/projects", undefined, owner.token)).data as ProjectSummary[];
    assert.equal(list.length, 1);
    assert.equal(list[0].name, "Bistro Wien");
    assert.equal(list[0].members, 1);
    assert.deepEqual((await call("GET", "/api/projects", undefined, guest.token)).data, []);

    // A non-member cannot create the link; unknown projects are 404.
    assert.equal((await call("POST", `/api/projects/${state.projectId}/invites`, undefined, guest.token)).status, 403);
    assert.equal((await call("POST", `/api/projects/unknown123/invites`, undefined, owner.token)).status, 404);
    assert.equal((await call("POST", `/api/projects/${state.projectId}/invites`)).status, 401);

    const inv1 = await call("POST", `/api/projects/${state.projectId}/invites`, undefined, owner.token);
    const inv2 = await call("POST", `/api/projects/${state.projectId}/invites`, undefined, owner.token);
    assert.equal(inv1.status, 200);
    assert.equal(inv1.data.projectId, state.projectId);
    assert.equal(inv1.data.token, inv2.data.token);
    const token = inv1.data.token as string;

    const info = await call("GET", `/api/invites/${token}`);
    assert.deepEqual(info.data, { projectId: state.projectId, name: "Bistro Wien", client: "Frau Huber", invitedBy: "Olga", members: 1 });
    assert.equal((await call("GET", `/api/invites/doesnotexist12345678`)).status, 404);

    assert.equal((await call("POST", `/api/invites/${token}/accept`)).status, 401);
    const acc1 = await call("POST", `/api/invites/${token}/accept`, undefined, guest.token);
    const acc2 = await call("POST", `/api/invites/${token}/accept`, undefined, guest.token);
    assert.deepEqual(acc1.data, { projectId: state.projectId });
    assert.deepEqual(acc2.data, { projectId: state.projectId });
    const members = store.states.get(state.projectId)!.members;
    assert.equal(members.length, 2);
    assert.equal(members[1].role, "member");
    assert.equal(members[1].name, "Gus");

    // The owner accepting their own link changes nothing.
    await call("POST", `/api/invites/${token}/accept`, undefined, owner.token);
    assert.equal(store.states.get(state.projectId)!.members.length, 2);
    assert.equal(store.states.get(state.projectId)!.members[0].role, "owner");

    const guestList = (await call("GET", "/api/projects", undefined, guest.token)).data as ProjectSummary[];
    assert.equal(guestList.length, 1);
    assert.equal(guestList[0].members, 2);

    // Now a member, the guest gets the same link.
    const inv3 = await call("POST", `/api/projects/${state.projectId}/invites`, undefined, guest.token);
    assert.equal(inv3.data.token, token);

    const out = await call("POST", "/api/auth/logout", undefined, guest.token);
    assert.deepEqual(out.data, { ok: true });
    assert.equal((await call("GET", "/api/auth/me", undefined, guest.token)).status, 401);
  });

  test("login over HTTP; a token in the query is not accepted", async () => {
    await call("POST", "/api/auth/register", { name: "Hans", email: "hans@example.com", password: "geheim123" });
    const wrong = await call("POST", "/api/auth/login", { email: "hans@example.com", password: "falsch123" });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.error, "E-Mail oder Passwort ist falsch.");
    const ok = await call("POST", "/api/auth/login", { email: "hans@example.com", password: "geheim123" });
    assert.equal(ok.status, 200);
    assert.equal((await call("GET", `/api/auth/me?token=${ok.data.token}`)).status, 401);
    assert.equal((await call("GET", "/api/auth/me", undefined, ok.data.token)).data.name, "Hans");
  });

  test("project body limit is 2 MB, other bodies 64 KB", async () => {
    const s = (await call("POST", "/api/auth/register", { name: "Ida", email: "ida@example.com", password: "geheim123" })).data as Session;
    const big = "a".repeat(300_000);
    const ok = await call("POST", "/api/projects", { name: "Groß", description: "x", context: [1, 2, 3, 4, 5].map((i) => ({ title: `T${i}`, content: big })) }, s.token);
    assert.equal(ok.status, 201);
    const tooBig = await call("POST", "/api/projects", { name: "Zu groß", description: "x", context: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ title: `T${i}`, content: big })) }, s.token);
    assert.equal(tooBig.status, 413);
    const tooLongDoc = await call("POST", "/api/projects", { name: "Doc", description: "x", context: [{ title: "T", content: "a".repeat(400_001) }] }, s.token);
    assert.equal(tooLongDoc.status, 413);
    assert.equal((await call("PATCH", "/api/auth/me", { name: "x".repeat(70_000) }, s.token)).status, 413);
  });

  test("profile patch reaches the member lists of all projects", async () => {
    const a = (await call("POST", "/api/auth/register", { name: "Rita", email: "rita@example.com", password: "geheim123" })).data as Session;
    const mk = async (name: string) =>
      ((await call("POST", "/api/projects", { name, description: "x", context: [], team: [] }, a.token)).data as BuildState).projectId;
    const p1 = await mk("Eins");
    const p2 = await mk("Zwei");
    const renamed = await call("PATCH", "/api/auth/me", { name: "Rita R.", avatar: 3 }, a.token);
    assert.equal(renamed.status, 200);
    for (const p of [p1, p2]) {
      const m = store.states.get(p)!.members.find((x) => x.id === a.user.id)!;
      assert.equal(m.name, "Rita R.");
      assert.equal(m.avatar, 3);
    }
  });
});

describe("project creation limits", () => {
  test("per hour and in total, per user", async () => {
    let now = 1_000_000;
    const storage = new MemoryStorage();
    const auth = new AuthService(storage);
    const store = new FakeStore();
    const planned: string[] = [];
    const handler = createAuthApi({ auth, invites: new InviteService(storage), store, runner: { plan: (id) => planned.push(id) }, now: () => now });
    const server = createServer((req, res) => {
      if (!handler(req, res)) res.writeHead(418).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const s = await auth.register({ name: "Lea", email: "lea@example.com", password: "geheim123" });
      const create = async () =>
        (await fetch(base + "/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.token}` },
          body: JSON.stringify({ name: "P", description: "x" }),
        })).status;
      for (let i = 0; i < 10; i++) assert.equal(await create(), 201);
      const limited = await fetch(base + "/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.token}` },
        body: JSON.stringify({ name: "P", description: "x" }),
      });
      assert.equal(limited.status, 429);
      assert.match(((await limited.json()) as { error: string }).error, /Stunde/);
      assert.equal(planned.length, 10, "no planning call for a refused project");
      for (let h = 0; h < 4; h++) {
        now += 61 * 60 * 1000;
        for (let i = 0; i < 10; i++) assert.equal(await create(), 201);
      }
      now += 61 * 60 * 1000;
      assert.equal(await create(), 409, "at most 50 own projects");
      assert.equal(planned.length, 50);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
