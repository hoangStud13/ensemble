// Build flow end to end, scripted agents, no AI key, no pauses:
//   npx tsx --test tests/build.test.ts   (from backend/)
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import type { User } from "../../shared/api";
import type { BuildMember, BuildState } from "../../shared/build";
import type { Auth } from "../src/auth/types";
import { createBuildApi } from "../src/build/api";
import { bookingRuleFrom, checkLinks, decideBooking } from "../src/build/checks";
import { parseAgentOutput } from "../src/build/parse";
import { loadRoles, parseRoleFile } from "../src/build/roles";
import { BuildRunner } from "../src/build/runner";
import { ProjectStore } from "../src/build/store";
import { HttpError } from "../src/http/errors";
import type { Storage } from "../src/storage/storage";

const PORT = 8932;
const BASE = `http://localhost:${PORT}`;
const AGENTS = join(dirname(fileURLToPath(import.meta.url)), "..", "agents");

class MemStorage implements Storage {
  readonly label = "Speicher";
  readonly data = new Map<string, Buffer>();
  async get(key: string) {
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

const users: Record<string, User> = {
  "tok-anna": { id: "u-anna", name: "Anna", email: "anna@example.com" },
  "tok-ben": { id: "u-ben", name: "Ben", email: "ben@example.com" },
  "tok-eve": { id: "u-eve", name: "Eve", email: "eve@example.com" },
};

/** Fake accounts: the token is also the session id; only the Authorization header counts. */
const auth: Auth = {
  async userFromRequest(req: IncomingMessage) {
    const header = req.headers.authorization ?? "";
    return users[header.startsWith("Bearer ") ? header.slice(7) : ""] ?? null;
  },
  async requireUser(req: IncomingMessage, url: URL) {
    return (await this.requireSession(req, url)).user;
  },
  async requireSession(req: IncomingMessage) {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const user = users[token];
    if (!user) throw new HttpError(401, "Bitte anmelden.");
    return { user, sessionId: token };
  },
  async sessionValid(sessionId: string) {
    return sessionId in users;
  },
  onSessionEnd() {
    return () => {};
  },
};

const member = (token: string, role: BuildMember["role"] = "member"): BuildMember => ({ id: users[token]!.id, name: users[token]!.name, role, joinedAt: Date.now() });

async function call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: any }> {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const isJson = (res.headers.get("content-type") ?? "").includes("json");
  return { status: res.status, body: isJson && text ? JSON.parse(text) : text };
}

async function waitFor(store: ProjectStore, id: string, check: (s: BuildState) => boolean, what: string): Promise<BuildState> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const s = store.peek(id);
    if (check(s)) return s;
    if (s.error) throw new Error(`run failed while waiting for ${what}: ${s.error}`);
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timeout waiting for ${what}: phase ${store.peek(id).phase}`);
}

const BOOKING_RULE = `Die Online-Reservierung richtet sich nach der Anzahl der Gäste.

| Gäste | Verhalten |
|---|---|
| 1–6 | Direkt buchen |
| 7–12 | Anfrage senden |
| ab 13 | Telefonnummer anzeigen |

Telefon: +43 1 555 01 00`;

describe("build flow (scripted)", () => {
  const storage = new MemStorage();
  const roles = loadRoles(AGENTS);
  const store = new ProjectStore(storage);
  const runner = new BuildRunner(store, null, { paceMs: 0, thinkMs: 0, roles });
  const handler = createBuildApi(store, runner, auth);
  let server: Server;
  const id = "bistrotest01";

  before(async () => {
    server = createServer((req, res) => {
      if (!handler(req, res)) res.writeHead(404).end("not mine");
    });
    await new Promise<void>((r) => server.listen(PORT, r));
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await store.flush();
  });

  test("create: context in the brain, standard team, planning", async () => {
    const s = await store.create(
      id,
      {
        name: "Bistro Wien",
        client: "Bistro Wien · Frau Huber",
        description: "Online-Reservierung für die Website des Bistros.",
        context: [
          { title: "Buchungsregel", content: BOOKING_RULE, source: "Upload" },
          { title: "Kickoff", content: "- Design: hell, ruhig, Logo oben links.\n- Go-live vor Silvester gewünscht." },
        ],
        team: [],
      },
      member("tok-anna", "owner"),
    );
    assert.equal(s.phase, "planning");
    assert.deepEqual(s.team.map((a) => a.role), ["pm", "frontend", "backend", "qa"]);
    assert.equal(s.team[0]!.name, roles.pm.name);
    assert.ok(s.brain.some((b) => b.path === "kontext/buchungsregel.md" && b.kind === "context"));
    await store.addMember(id, member("tok-ben"));
    await store.addMember(id, member("tok-ben"));
    assert.equal(store.peek(id).members.length, 2, "addMember is idempotent");
    await assert.rejects(store.create(id, { name: "x", client: "", description: "", context: [], team: [] }, member("tok-anna", "owner")));
  });

  test("routes: 401 without login, 403 for non-members, collection and invites left to the other handler", async () => {
    assert.equal((await call("GET", `/api/projects/${id}/state`)).status, 401);
    assert.equal((await call("GET", `/api/projects/${id}/state`, "tok-eve")).status, 403);
    assert.equal((await call("GET", "/api/projects", "tok-anna")).status, 404);
    assert.equal((await call("POST", `/api/projects/${id}/invites`, "tok-anna")).status, 404);
    const ok = await call("GET", `/api/projects/${id}/state`, "tok-ben");
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ai, "scripted");
    assert.ok(ok.body.aiLabel);
  });

  test("plan: PM puts tickets and one decision on the board", async () => {
    runner.plan(id);
    const s = await waitFor(store, id, (x) => x.phase === "setup", "plan");
    const tickets = s.tasks.filter((t) => t.iteration === 1);
    assert.ok(tickets.length >= 5, `tickets: ${tickets.length}`);
    assert.ok(tickets.every((t) => t.status === "backlog" && t.agentId && t.createdBy === "pm"));
    assert.ok(tickets.some((t) => t.dependsOn.length > 0), "dependencies are resolved to ids");
    assert.ok(tickets.every((t) => /^BIS-\d+$/.test(t.key)));
    assert.equal(s.decisions.length, 1);
    assert.ok(s.decisions[0]!.options.length >= 2);
    assert.ok(s.brain.some((b) => b.path === "plan/iteration-1.md" && b.kind === "agent"));
    assert.equal(s.team.find((a) => a.role === "pm")!.status, "waiting");
  });

  test("start is refused while a decision is open; tickets are validated", async () => {
    assert.equal((await call("POST", `/api/projects/${id}/start`, "tok-anna")).status, 409);
    assert.equal((await call("POST", `/api/projects/${id}/tickets`, "tok-anna", { title: "x", role: "designer" })).status, 400);
    const created = await call("POST", `/api/projects/${id}/tickets`, "tok-anna", { title: "Impressum ergänzen", role: "frontend", priority: "niedrig" });
    assert.equal(created.status, 200);
    const ticket = (created.body as BuildState).tasks.find((t) => t.title === "Impressum ergänzen")!;
    assert.equal(ticket.createdBy, "user");
    assert.equal(ticket.iteration, 1);
    assert.equal((await call("PATCH", `/api/projects/${id}/tickets/${ticket.id}`, "tok-ben", { priority: "sehr hoch" })).status, 400);
    assert.equal((await call("PATCH", `/api/projects/${id}/tickets/${ticket.id}`, "tok-ben", { dependsOn: [ticket.id] })).status, 400);
    const first = store.peek(id).tasks[0]!;
    assert.equal((await call("PATCH", `/api/projects/${id}/tickets/${first.id}`, "tok-ben", { dependsOn: [ticket.id] })).status, 200);
    assert.equal((await call("PATCH", `/api/projects/${id}/tickets/${ticket.id}`, "tok-ben", { dependsOn: [first.id] })).status, 400, "cycle");
    assert.equal((await call("DELETE", `/api/projects/${id}/tickets/${ticket.id}`, "tok-ben")).status, 200);
    assert.ok(!store.peek(id).tasks.some((t) => t.id === ticket.id));
    assert.deepEqual(store.peek(id).tasks[0]!.dependsOn, [], "deleting removes the dependency");
  });

  test("decision: first valid answer wins, stored in the brain", async () => {
    const d = store.peek(id).decisions[0]!;
    assert.equal((await call("POST", `/api/projects/${id}/decisions/${d.id}/answer`, "tok-ben", { option: "Gar nicht" })).status, 400);
    const [a, b] = await Promise.all([
      call("POST", `/api/projects/${id}/decisions/${d.id}/answer`, "tok-ben", { option: d.options[1] }),
      call("POST", `/api/projects/${id}/decisions/${d.id}/answer`, "tok-anna", { option: d.options[0] }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const s = store.peek(id);
    const winner = a.status === 200 ? "Ben" : "Anna";
    assert.equal(s.decisions[0]!.answer!.by, winner);
    const brain = await store.readBrain(id);
    const doc = brain.find((x) => x.kind === "decision");
    assert.ok(doc && doc.path.startsWith("beschluesse/") && doc.content.includes(winner));
    assert.ok(s.events.some((e) => e.kind === "decision" && e.from === winner));
    assert.notEqual(s.team.find((x) => x.role === "pm")!.status, "waiting");
  });

  test("build: every ticket reaches review, QA sends one back once, site implements the booking rule", async () => {
    const started = await call("POST", `/api/projects/${id}/start`, "tok-anna");
    assert.equal(started.status, 200);
    const s = await waitFor(store, id, (x) => x.phase === "review", "build 1");
    const tickets = s.tasks.filter((t) => t.iteration === 1);
    assert.ok(tickets.every((t) => t.status === "review"), tickets.map((t) => `${t.key}:${t.status}`).join(" "));
    assert.ok(tickets.every((t) => t.report), "every ticket has a QA report");
    assert.equal(s.iteration, 1);
    for (const f of ["index.html", "styles.css", "app.js", "data.js", "api.js", "booking.js"]) assert.ok(s.site!.files.includes(f), f);
    assert.ok(s.events.some((e) => e.kind === "task" && /zurück an/.test(e.text)), "QA returned a ticket");
    assert.ok(s.events.some((e) => e.kind === "file"));
    assert.ok(s.events.some((e) => e.kind === "message" && e.to && e.to !== "team"), "agents talk to each other");
    const brain = await store.readBrain(id);
    assert.ok(brain.some((b) => b.path === "kontext/buchungsregel.md"));
    assert.ok(brain.some((b) => b.kind === "decision"));
    assert.ok(brain.some((b) => b.path.startsWith("entwuerfe/")), "PM ticket produced a document");
    assert.ok(brain.some((b) => b.path === "tests/testbericht-v1.md"));
    assert.ok(storage.data.has(`projects/${id}/history/v1/index.html`));

    const files = await store.readSite(id);
    assert.deepEqual(checkLinks(files), []);
    // Syntax only: every generated script compiles.
    for (const f of files.filter((x) => x.path.endsWith(".js"))) new vm.Script(f.content, { filename: f.path });
    const code = files.find((f) => f.path === "data.js")!.content + "\n" + files.find((f) => f.path === "booking.js")!.content + "\n;decideBooking";
    const decide = vm.runInNewContext(code, {}) as (n: number) => string;
    assert.equal(decide(1), "direct");
    assert.equal(decide(6), "direct");
    assert.equal(decide(7), "request");
    assert.equal(decide(12), "request");
    assert.equal(decide(13), "phone");
    assert.equal(decide(0), "invalid");

    const res = await fetch(`${BASE}/sites/${id}/index.html`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-security-policy") ?? "", /sandbox/);
    assert.equal((await fetch(`${BASE}/sites/${id}/../project.json`)).status, 404);
  });

  test("stream: members get state snapshots", async () => {
    const ctrl = new AbortController();
    const { ticket } = (await call("POST", `/api/projects/${id}/stream-ticket`, "tok-ben")).body as { ticket: string };
    const res = await fetch(`${BASE}/api/projects/${id}/stream?ticket=${ticket}`, { signal: ctrl.signal });
    assert.equal(res.status, 200);
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    assert.match(text, /^data: /);
    const state = JSON.parse(text.slice(6).split("\n\n")[0]!) as BuildState;
    assert.ok(state.present.includes("u-ben"), "presence holds user ids");
    ctrl.abort();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(store.presentIds(id), []);
  });

  test("feedback round: every member confirms → iteration 2 with a decision → auto start → review", async () => {
    {
      assert.equal((await call("POST", `/api/projects/${id}/feedback`, "tok-anna", { text: "Akzentfarbe bitte grün, und bei Gruppenbuchungen einen Hinweis zur Anzahlung" })).status, 200);
      assert.equal((await call("POST", `/api/projects/${id}/confirm`, "tok-anna")).status, 200);
      assert.equal(store.peek(id).phase, "review", "Ben has not confirmed yet");
      assert.equal((await call("POST", `/api/projects/${id}/confirm`, "tok-ben")).status, 200);

      let s = await waitFor(store, id, (x) => x.iteration === 2 && x.phase === "setup", "plan 2");
      assert.ok(s.tasks.filter((t) => t.iteration === 1).every((t) => t.status === "done"));
      assert.ok(s.tasks.some((t) => t.iteration === 2 && /Anmerkung umsetzen/.test(t.title)));
      const open = s.decisions.find((d) => !d.answer)!;
      assert.ok(open, "the booking feedback raised a decision");
      assert.ok(s.team.some((a) => a.status === "waiting"));

      assert.equal((await call("POST", `/api/projects/${id}/decisions/${open.id}/answer`, "tok-ben", { option: open.options[0] })).status, 200);
      s = await waitFor(store, id, (x) => x.phase === "review" && x.iteration === 2, "build 2");
      assert.ok(s.tasks.filter((t) => t.iteration === 2).every((t) => t.status === "review"));
      const css = (await store.readSite(id)).find((f) => f.path === "styles.css")!.content;
      assert.match(css, /#2f7d4f/, "the site turned green");
      const html = (await store.readSite(id)).find((f) => f.path === "index.html")!.content;
      assert.match(html, /Neu in Version 2/);

      // No feedback this time: both confirm → approved, logged with names.
      await call("POST", `/api/projects/${id}/confirm`, "tok-anna");
      await call("POST", `/api/projects/${id}/confirm`, "tok-ben");
      s = store.peek(id);
      assert.equal(s.phase, "approved");
      assert.ok(s.events.some((e) => /Version 2 freigegeben von Anna, Ben/.test(e.text)));
      assert.ok(s.tasks.filter((t) => t.iteration === 2).every((t) => t.status === "done"));
      assert.ok(s.events.some((e) => e.kind === "approval" && /Version 2 freigegeben/.test(e.text)), "the approval event has kind approval");
      assert.ok(s.brain.some((b) => b.path === "freigaben/version-2.md"), "approval doc is written before the request returns");
      assert.deepEqual(store.approvals(id).map((a) => [a.kind, a.iteration, a.by.map((b) => b.id).sort().join(",")]), [["version", 2, "u-anna,u-ben"]]);
    }
  });

  test("brain CRUD and uploads", async () => {
    const put = await call("PUT", `/api/projects/${id}/brain`, "tok-ben", { title: "Öffnungszeiten", content: "Di–So 11–23 Uhr" });
    assert.equal(put.status, 200);
    const entry = (put.body as BuildState).brain.find((b) => b.title === "Öffnungszeiten")!;
    assert.equal(entry.kind, "context");
    assert.equal((await call("PUT", `/api/projects/${id}/brain`, "tok-ben", { path: "../x.md", title: "x", content: "y" })).status, 400);
    const up = await call("POST", `/api/projects/${id}/uploads`, "tok-anna", { name: "Speisekarte.md", content: "# Speisekarte\nSchnitzel" });
    assert.equal(up.status, 200);
    assert.ok((up.body as BuildState).brain.some((b) => b.path === "uploads/speisekarte.md" && b.kind === "context"));
    assert.equal((up.body as BuildState).uploads.length, 1);
    const all = await call("GET", `/api/projects/${id}/brain`, "tok-anna");
    assert.ok(all.body.some((b: { title: string; content: string }) => b.title === "Öffnungszeiten" && b.content.includes("11–23")));
    assert.equal((await call("DELETE", `/api/projects/${id}/brain?path=${encodeURIComponent(entry.path)}`, "tok-anna")).status, 200);
    assert.equal((await call("DELETE", `/api/projects/${id}/brain?path=${encodeURIComponent(entry.path)}`, "tok-anna")).status, 404);
  });

  test("restart: an interrupted run is put back into setup", async () => {
    store.mutate(id, (s) => ({ ...s, phase: "building", tasks: s.tasks.map((t, i) => (i === 0 ? { ...t, status: "doing" } : t)) }));
    await store.flush();
    const fresh = new ProjectStore(storage);
    const s = (await fresh.get(id))!;
    assert.equal(s.phase, "setup");
    assert.ok(s.error);
    assert.equal(s.tasks[0]!.status, "backlog");
  });
});

describe("context source and member profile", () => {
  const store = new ProjectStore(new MemStorage());
  const handler = createBuildApi(store, new BuildRunner(store, null, { paceMs: 0, thinkMs: 0, roles: loadRoles(AGENTS) }), auth);
  let server: Server;
  let base = "";
  const id = "sourcetest01";

  const api = async (method: string, path: string, token: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  before(async () => {
    server = createServer((req, res) => {
      if (!handler(req, res)) res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    await store.create(
      id,
      {
        name: "Quelle",
        client: "",
        description: "Test",
        context: [
          { title: "Aus Slack", content: "Chatverlauf", source: "Slack" },
          { title: "Notiz", content: "Text hier", source: "Text" },
          { title: "Ohne", content: "Keine Quelle" },
        ],
        team: [],
      },
      member("tok-anna", "owner"),
    );
    await store.addMember(id, member("tok-ben"));
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await store.flush();
  });

  test("source is stored, kept on replace, set for uploads and returned by GET brain", async () => {
    const sourceOf = (list: { title: string; source?: string }[], title: string) => list.find((b) => b.title === title)?.source;
    const got = await api("GET", `/api/projects/${id}/brain`, "tok-ben");
    assert.equal(sourceOf(got.body, "Aus Slack"), "Slack");
    assert.equal(sourceOf(got.body, "Notiz"), "Text");
    assert.equal(sourceOf(got.body, "Ohne"), undefined);
    assert.equal(sourceOf(got.body, "Projektbeschreibung"), undefined);

    const up = await api("POST", `/api/projects/${id}/uploads`, "tok-ben", { name: "Karte.md", content: "# Karte\nSchnitzel" });
    assert.equal(sourceOf(up.body.brain, "Karte"), "Upload");

    // A person replaces the Slack document: the origin stays.
    const put = await api("PUT", `/api/projects/${id}/brain`, "tok-ben", { path: "kontext/aus-slack.md", title: "Aus Slack", content: "Neu" });
    assert.equal(put.status, 200);
    assert.equal(sourceOf(put.body.brain, "Aus Slack"), "Slack");
    const again = await api("GET", `/api/projects/${id}/brain`, "tok-anna");
    assert.equal(sourceOf(again.body, "Aus Slack"), "Slack");
    assert.equal(again.body.find((b: { title: string }) => b.title === "Aus Slack").content, "Neu");
  });

  test("updateMember changes only the member entry (presence and confirmations hold ids); idempotent; no-op for strangers", async () => {
    const seen: BuildState[] = [];
    const off = store.subscribe(id, "c1", "u-ben", (s) => seen.push(s));
    store.mutate(id, (s) => ({ ...s, confirmed: ["u-ben", "u-anna"] }));
    assert.deepEqual(store.presentIds(id), ["u-ben"]);
    const before = seen.length;

    await store.updateMember(id, "u-ben", { name: "Benedikt", avatar: 5 });
    const s = store.peek(id);
    const ben = s.members.find((m) => m.id === "u-ben")!;
    assert.equal(ben.name, "Benedikt");
    assert.equal(ben.avatar, 5);
    assert.deepEqual(store.view(s).present, ["u-ben"]);
    assert.deepEqual(s.confirmed, ["u-ben", "u-anna"]);
    assert.ok(seen.length > before, "stream clients are notified");
    assert.equal(seen.at(-1)!.members.find((m) => m.id === "u-ben")!.name, "Benedikt");

    // Same patch again changes nothing and sends nothing.
    const count = seen.length;
    await store.updateMember(id, "u-ben", { name: "Benedikt", avatar: 5 });
    assert.equal(seen.length, count);
    // Not a member: ignored.
    await store.updateMember(id, "u-eve", { name: "Evelyn" });
    assert.equal(seen.length, count);
    assert.ok(!store.peek(id).members.some((m) => m.name === "Evelyn"));
    await store.updateMember("nope", "u-ben", { name: "X" });
    off();
  });
});

describe("live mode with a fake model", () => {
  test("every prompt carries the brain; sloppy output is parsed; QA failure gets one repair", async () => {
    const calls: { system: string; user: string; model?: string }[] = [];
    let qaCalls = 0;
    const ai = {
      label: "Fake",
      async complete(system: string, user: string, opts?: { model?: string }) {
        calls.push({ system, user, model: opts?.model });
        if (system.includes("=== TICKET T1 ===")) {
          return "Klar, hier der Plan:\n```\n## === TICKET T1 ===\n**Titel:** Startseite\nRolle: Frontend\nPriorität: hoch\n=== TICKET T2 ===\nTitel: Prüfen\nRolle: QA\nAbhängig von: T1\n=== END ===\n```";
        }
        if (system.includes("=== RESULT")) {
          qaCalls++;
          return `=== RESULT LIV-1 ${qaCalls === 1 ? "fehler" : "bestanden"} ===\nTitel fehlt.\n=== REPORT ===\nBericht ${qaCalls}\n=== END ===`;
        }
        return "=== FILE index.html ===\n```html\n<!doctype html><title>Live</title>\n```\n=== MESSAGE qa ===\nBitte prüfen.\n=== END ===";
      },
    };
    const store = new ProjectStore(new MemStorage());
    const roles = loadRoles(AGENTS);
    roles.frontend = { ...roles.frontend, model: "grok-test" };
    const runner = new BuildRunner(store, ai, { paceMs: 0, roles });
    await store.create("live1", { name: "Live Test", client: "K", description: "Test", context: [{ title: "Notiz", content: "Geheimtipp: Kaiserschmarrn" }], team: [] }, member("tok-anna", "owner"));
    assert.equal(store.view(store.peek("live1")).ai, "live");
    runner.plan("live1");
    let s = await waitFor(store, "live1", (x) => x.phase === "setup", "live plan");
    assert.deepEqual(s.tasks.map((t) => [t.key, t.role]), [["LIV-1", "frontend"], ["LIV-2", "qa"]]);
    assert.deepEqual(s.tasks[1]!.dependsOn, [s.tasks[0]!.id]);
    assert.ok(runner.start("live1"));
    s = await waitFor(store, "live1", (x) => x.phase === "review", "live build");
    assert.equal(qaCalls, 2);
    assert.ok(s.tasks.every((t) => t.status === "review"));
    assert.ok(calls.every((c) => c.user.includes("Geheimtipp: Kaiserschmarrn")), "brain in every prompt");
    assert.ok(calls.some((c) => c.model === "grok-test"), "role model is passed on");
    assert.ok(calls.some((c) => c.user.includes("Titel fehlt.") && c.system.includes("=== FILE")), "repair prompt has the QA report");
    assert.equal((await store.readSite("live1"))[0]!.content, "<!doctype html><title>Live</title>\n");
  });

  test("a failing model puts the project back where people can act", async () => {
    const store = new ProjectStore(new MemStorage());
    const runner = new BuildRunner(store, { label: "Kaputt", complete: async () => "Ich kann das leider nicht." }, { paceMs: 0, roles: loadRoles(AGENTS) });
    await store.create("live2", { name: "X", client: "", description: "", context: [], team: [] }, member("tok-anna", "owner"));
    runner.plan("live2");
    const until = Date.now() + 5000;
    while (!store.peek("live2").error && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
    const s = store.peek("live2");
    assert.equal(s.phase, "setup");
    assert.match(s.error ?? "", /keine Tickets/);
    assert.ok(s.team.every((a) => a.status === "idle"));
    assert.equal(s.tasks.length, 0);
  });
});

describe("old project.json loads", () => {
  test("missing fields are filled", async () => {
    const storage = new MemStorage();
    await storage.put(
      "projects/old/project.json",
      JSON.stringify({ projectId: "old", name: "Alt", client: "", description: "", phase: "review", iteration: 1, team: [{ id: "a", role: "pm", name: "PM", status: "idle" }], uploads: [], brain: [{ path: "x.md", title: "X" }], tasks: [{ id: "t", key: "T-1", title: "A", role: "frontend", agentId: "a", status: "todo", iteration: 1 }], events: [], site: null, feedback: [], questions: [], confirmed: [], present: [], ai: "scripted" }),
    );
    const s = (await new ProjectStore(storage).get("old"))!;
    assert.deepEqual(s.members, []);
    assert.deepEqual(s.decisions, []);
    assert.deepEqual(s.team[0]!.files, []);
    assert.equal(s.tasks[0]!.status, "backlog");
    assert.equal(s.brain[0]!.kind, "agent");
  });
});

describe("parser tolerance", () => {
  test("fenced answer, decorated headers, file fences, paths", () => {
    const out = parseAgentOutput(
      [
        "```",
        "Hier ist meine Antwort:",
        "### === FILE ./Index.html ===",
        "```html",
        "<!doctype html><title>x</title>",
        "```",
        "**=== FILE: styles.css ===**",
        "body { color: red; }",
        "=== FILE ../secret.js ===",
        "alert(1)",
        "=== FILE /etc/passwd ===",
        "root",
        "=== BRAIN Notiz ===",
        "=== Wichtig ===",
        "bleibt Inhalt",
        "=== MESSAGE Backend ===",
        "Bitte data.js prüfen.",
        "=== END ===",
        "```",
      ].join("\n"),
    );
    assert.deepEqual(out.files.map((f) => f.path), ["index.html", "styles.css"]);
    assert.equal(out.files[0]!.content, "<!doctype html><title>x</title>\n");
    assert.match(out.brain[0]!.content, /=== Wichtig ===\nbleibt Inhalt/);
    assert.deepEqual(out.messages, [{ to: "backend", text: "Bitte data.js prüfen." }]);
  });

  test("tickets with German or English fields, deps after the description, bad role dropped", () => {
    const out = parseAgentOutput(`=== TICKET T1 ===
Titel: Startseite
Rolle: Frontend
Priorität: Hoch
Beschreibung:
Hero und Navigation.
Abhängig von: T0
=== TICKET T2 | backend | low ===
**Title**: Datenmodul
Depends on: T1, keine
=== TICKET T3 ===
Titel: Kaffee kochen
Rolle: Barista
=== TICKET ===
Formular bauen
role: qa
=== END ===`);
    assert.equal(out.tickets.length, 3);
    assert.deepEqual(out.tickets[0], { ref: "T1", title: "Startseite", description: "Hero und Navigation.", role: "frontend", priority: "hoch", dependsOn: ["T0"] });
    assert.equal(out.tickets[1]!.role, "backend");
    assert.equal(out.tickets[1]!.priority, "niedrig");
    assert.deepEqual(out.tickets[1]!.dependsOn, ["T1"]);
    assert.equal(out.tickets[2]!.title, "Formular bauen");
    assert.equal(out.tickets[2]!.ref, "#3");
  });

  test("decisions need 2–4 options; results understand verdicts", () => {
    const out = parseAgentOutput(`=== DECISION ===
Frage: Welche Farbe?
Ticket: T1
- Rot
- Blau
=== DECISION ===
Nur eine Option?
- Ja
=== RÜCKFRAGE ===
Wann live?
1. Sofort
2. Später
3) Nie
A. Morgen
B. Übermorgen
=== RESULT BIS-3 nicht bestanden ===
Grenze 12/13 falsch.
=== RESULT BIS-4 bestanden ===
OK
=== RESULT 5 ===
Alles gut.
=== END ===`);
    assert.equal(out.decisions.length, 2);
    assert.deepEqual(out.decisions[0], { text: "Welche Farbe?", options: ["Rot", "Blau"], ticket: "T1" });
    assert.equal(out.decisions[1]!.options.length, 4);
    assert.deepEqual(
      out.results.map((r) => [r.ticket, r.pass]),
      [["BIS-3", false], ["BIS-4", true], ["5", true]],
    );
  });
});

describe("booking rule", () => {
  test("found in table and prose, boundaries 6/7 and 12/13", () => {
    for (const text of [BOOKING_RULE, "Bis zu 6 Gäste buchen direkt. Bei 7 bis 12 Gästen prüft das Bistro die Anfrage. Ab 13 Gästen erscheint die Telefonnummer."]) {
      const rule = bookingRuleFrom(text)!;
      assert.deepEqual(rule, { directMax: 6, requestMax: 12 });
      assert.equal(decideBooking(rule, 6), "direct");
      assert.equal(decideBooking(rule, 7), "request");
      assert.equal(decideBooking(rule, 12), "request");
      assert.equal(decideBooking(rule, 13), "phone");
    }
    assert.equal(bookingRuleFrom("Ein Fotostudio in Graz mit Kontaktformular."), null);
  });
});

describe("role files", () => {
  test("all four load; a broken file gives a clear error", () => {
    const roles = loadRoles(AGENTS);
    assert.deepEqual(Object.keys(roles).sort(), ["backend", "frontend", "pm", "qa"]);
    assert.match(roles.pm.prompt, /Rückfrage/);
    assert.throws(() => loadRoles(join(AGENTS, "missing")), /Agentenrolle "pm" fehlt/);
    assert.throws(() => parseRoleFile("kein frontmatter", "x.md"), /Frontmatter/);
  });
});
