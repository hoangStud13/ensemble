// Regression tests for the review findings: domain rules (first answer wins, who confirms,
// records), stream auth, cost limits and the smaller server fixes. Ephemeral ports only.
//   npx tsx --test tests/rules.test.ts   (from backend/)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app";
import { AgentError, INTERNAL_RUN_ERROR } from "../src/build/ai";
import { SITE_CSP, uploadName } from "../src/build/api";
import { ProjectStore } from "../src/build/store";
import { LIMITS } from "../src/config/limits";
import * as storageIndex from "../src/storage/index";
import { FsStorage } from "../src/storage/storage";
import { delayedPost, MemStorage, member, reviewProject, reviewTicket, sleep, startApi, waitFor, type TestApi } from "./helpers";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Opens the event stream with a fresh ticket; returns the reader after the first snapshot. */
async function openStream(api: TestApi, id: string, token: string) {
  const t = await api.call("POST", `/api/projects/${id}/stream-ticket`, token);
  assert.equal(t.status, 200);
  const ctrl = new AbortController();
  const res = await fetch(`${api.base}/api/projects/${id}/stream?ticket=${t.body.ticket}`, { signal: ctrl.signal });
  assert.equal(res.status, 200);
  const reader = res.body!.getReader();
  await reader.read();
  return { reader, abort: () => ctrl.abort(), ticket: t.body.ticket as string };
}

/** True when the stream ends within the time (data still in flight is read away). */
async function ends(reader: ReadableStreamDefaultReader<Uint8Array>, ms = 2000): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const r = await Promise.race([reader.read(), sleep(until - Date.now()).then(() => null)]);
    if (r === null) return false;
    if (r.done) return true;
  }
  return false;
}

describe("1. first answer wins under concurrency (F07)", () => {
  let api: TestApi;
  before(async () => {
    api = await startApi();
  });
  after(() => api.close());

  test("two answers whose bodies arrive after both headers: one 200, one 409, one decision document", async () => {
    const id = "race01";
    await api.store.create(id, { name: "Race", client: "", description: "x", context: [], team: [] }, member("tok-anna", "owner"));
    await api.store.addMember(id, member("tok-ben"));
    const pm = api.store.peek(id).team.find((a) => a.role === "pm")!;
    api.store.mutate(id, (s) => ({ ...s, phase: "setup", decisions: [{ id: "d1", agentId: pm.id, text: "Welche Farbe?", options: ["Rot", "Blau"] }] }));

    const a = delayedPost(api.base, `/api/projects/${id}/decisions/d1/answer`, "tok-anna", { option: "Rot" });
    const b = delayedPost(api.base, `/api/projects/${id}/decisions/d1/answer`, "tok-ben", { option: "Blau" });
    await sleep(60); // both requests passed the access check and wait for their bodies
    a.send();
    b.send();
    const [ra, rb] = await Promise.all([a.done, b.done]);
    assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
    const winner = ra.status === 200 ? "Anna" : "Ben";
    const s = api.store.peek(id);
    assert.equal(s.decisions[0]!.answer!.by, winner);
    assert.equal(s.brain.filter((x) => x.path.startsWith("beschluesse/")).length, 1);
    assert.equal(s.events.filter((e) => e.kind === "decision").length, 1);

    // Durable before the response: a restart right now (no flush) keeps the answer.
    const fresh = await new ProjectStore(api.storage).get(id);
    assert.equal(fresh!.decisions[0]!.answer!.by, winner);
  });

  test("parallel ticket creation gets distinct keys", async () => {
    const id = "race02";
    await api.store.create(id, { name: "Keys", client: "", description: "x", context: [], team: [] }, member("tok-anna", "owner"));
    api.store.mutate(id, (s) => ({ ...s, phase: "setup" }));
    const posts = Array.from({ length: 5 }, (_, i) => delayedPost(api.base, `/api/projects/${id}/tickets`, "tok-anna", { title: `T${i}`, role: "frontend" }));
    await sleep(60);
    posts.forEach((p) => p.send());
    const results = await Promise.all(posts.map((p) => p.done));
    assert.ok(results.every((r) => r.status === 200));
    const keys = api.store.peek(id).tasks.map((t) => t.key);
    assert.equal(new Set(keys).size, 5, keys.join(" "));
  });

  test("feedback never overwrites the phase of a round that started meanwhile", async () => {
    const id = "race03";
    await reviewProject(api.store, id);
    const p = delayedPost(api.base, `/api/projects/${id}/feedback`, "tok-anna", { text: "Bitte grün" });
    await sleep(60);
    api.store.mutate(id, (s) => ({ ...s, phase: "planning", iteration: 2 }));
    p.send();
    assert.equal((await p.done).status, 409);
    assert.equal(api.store.peek(id).phase, "planning");
    assert.equal(api.store.peek(id).feedback.length, 0);
  });
});

describe("2. every member has to confirm; a disconnect changes nothing", () => {
  let api: TestApi;
  before(async () => {
    api = await startApi();
  });
  after(() => api.close());

  test("one confirmation is not enough, a closing stream does not approve, a member who joins in review has to confirm", async () => {
    const id = "confirm01";
    await reviewProject(api.store, id);
    assert.equal((await api.call("POST", `/api/projects/${id}/confirm`, "tok-anna")).status, 200);
    // Nobody connected: the old fallback approved with the people who confirmed.
    assert.equal(api.store.peek(id).phase, "review");

    // Ben connects and leaves (reload, Wi-Fi): still waiting for him.
    const s = await openStream(api, id, "tok-ben");
    s.abort();
    await sleep(30);
    assert.equal(api.store.peek(id).phase, "review");

    await api.store.addMember(id, member("tok-eve"));
    assert.equal((await api.call("POST", `/api/projects/${id}/confirm`, "tok-ben")).status, 200);
    assert.equal(api.store.peek(id).phase, "review", "Eve joined during the review and has not confirmed");
    assert.equal((await api.call("POST", `/api/projects/${id}/confirm`, "tok-eve")).status, 200);
    assert.equal(api.store.peek(id).phase, "approved");
    assert.deepEqual(api.store.approvals(id)[0]!.by.map((b) => b.id).sort(), ["u-anna", "u-ben", "u-eve"]);
  });
});

describe("3. identity by user id", () => {
  let api: TestApi;
  before(async () => {
    api = await startApi();
  });
  after(() => api.close());

  test("renaming to another member's name does not count as that member's confirmation", async () => {
    const id = "ident01";
    await reviewProject(api.store, id);
    await api.call("POST", `/api/projects/${id}/confirm`, "tok-ben");
    await api.store.updateMember(id, "u-ben", { name: "Anna" });
    await api.call("POST", `/api/projects/${id}/confirm`, "tok-ben");
    const s = api.store.peek(id);
    assert.deepEqual(s.confirmed, ["u-ben"]);
    assert.equal(s.phase, "review");
    assert.equal(s.members.find((m) => m.id === "u-anna")!.name, "Anna");
  });

  test("presence holds user ids; a rename leaves it alone", async () => {
    const id = "ident02";
    await reviewProject(api.store, id);
    const s = await openStream(api, id, "tok-ben");
    await api.store.updateMember(id, "u-ben", { name: "Benedikt" });
    assert.deepEqual(api.store.view(api.store.peek(id)).present, ["u-ben"]);
    s.abort();
  });

  test("an old project.json with names in confirmed loads; unknown entries are dropped", async () => {
    const storage = new MemStorage();
    await storage.put(
      "projects/old2/project.json",
      JSON.stringify({ name: "Alt", phase: "review", iteration: 1, members: [member("tok-anna", "owner"), member("tok-ben")], confirmed: ["Anna", "u-ben", "Geist", 7] }),
    );
    const s = (await new ProjectStore(storage).get("old2"))!;
    assert.deepEqual(s.confirmed, ["u-ben"]);
  });
});

describe("4. approval and decision records are tamper-proof", () => {
  let api: TestApi;
  const id = "records01";
  before(async () => {
    api = await startApi();
    await reviewProject(api.store, id);
    await api.store.putBrain(id, { path: "beschluesse/farbe.md", title: "Beschluss: Farbe", kind: "decision", content: "Rot" });
    await api.store.putBrain(id, { path: "freigaben/version-1.md", title: "Freigabe Version 1", kind: "decision", content: "Anna" });
    await api.store.putBrain(id, { path: "alt/beschluss.md", title: "Alter Beschluss", kind: "decision", content: "x" });
  });
  after(() => api.close());

  test("PUT and DELETE on records are refused; no new documents under the record folders", async () => {
    for (const path of ["beschluesse/farbe.md", "freigaben/version-1.md", "alt/beschluss.md"]) {
      const put = await api.call("PUT", `/api/projects/${id}/brain`, "tok-ben", { path, title: "x", content: "geändert" });
      assert.equal(put.status, 403, path);
      assert.match(put.body.error, /Protokolle/);
      assert.equal((await api.call("DELETE", `/api/projects/${id}/brain?path=${encodeURIComponent(path)}`, "tok-ben")).status, 403, path);
    }
    assert.equal((await api.call("PUT", `/api/projects/${id}/brain`, "tok-ben", { path: "freigaben/version-9.md", title: "Fake", content: "x" })).status, 403);
    assert.equal((await api.call("PUT", `/api/projects/${id}/brain`, "tok-ben", { path: "beschluesse/neu.md", title: "Fake", content: "x" })).status, 403);
    const docs = (await api.call("GET", `/api/projects/${id}/brain`, "tok-anna")).body as { path: string; content: string }[];
    assert.equal(docs.find((d) => d.path === "beschluesse/farbe.md")!.content, "Rot");
  });

  test("POST approvals: event kind approval from the session user, durable record that outlives the event log", async () => {
    assert.equal((await api.call("POST", `/api/projects/${id}/approvals`, "tok-eve", { text: "x" })).status, 403);
    assert.equal((await api.call("POST", `/api/projects/${id}/approvals`, "tok-anna", { text: "" })).status, 400);
    assert.equal((await api.call("POST", `/api/projects/${id}/approvals`, "tok-anna", { text: "x".repeat(LIMITS.textChars + 1) })).status, 400);
    const res = await api.call("POST", `/api/projects/${id}/approvals`, "tok-anna", { text: "Angebot v1: Umfang und Kosten geprüft" });
    assert.equal(res.status, 200);
    const ev = (res.body.events as { kind: string; from: string; text: string }[]).at(-1)!;
    assert.equal(ev.kind, "approval");
    assert.equal(ev.from, "Anna");
    assert.match(ev.text, /Angebot v1/);
    const rec = api.store.approvals(id).at(-1)!;
    assert.deepEqual([rec.kind, rec.by, rec.what], ["release", [{ id: "u-anna", name: "Anna" }], "Angebot v1: Umfang und Kosten geprüft"]);

    // Stored at once (no flush), and the event log being cut does not touch it.
    for (let i = 0; i < 450; i++) api.store.addEvent(id, "system", "system", `Rauschen ${i}`);
    assert.ok(!api.store.peek(id).events.some((e) => e.kind === "approval"), "the event is trimmed away");
    assert.equal(api.store.approvals(id).length, 1);
    await api.store.persist(id);
    const fresh = new ProjectStore(api.storage);
    await fresh.get(id);
    assert.equal(fresh.approvals(id).at(-1)!.what, "Angebot v1: Umfang und Kosten geprüft");
    assert.ok(!("approvals" in fresh.view(fresh.peek(id))), "not part of the shared state");
  });
});

describe("5. stream auth", () => {
  let api: TestApi;
  let clock = 1_000_000;
  before(async () => {
    api = await startApi({ api: { now: () => clock } });
    await reviewProject(api.store, "streamA");
    await reviewProject(api.store, "streamB");
  });
  after(() => api.close());

  test("no ticket, a session token in the URL, a non-member: refused", async () => {
    assert.equal((await fetch(`${api.base}/api/projects/streamA/stream`)).status, 401);
    assert.equal((await fetch(`${api.base}/api/projects/streamA/stream?token=tok-anna`)).status, 401);
    assert.equal((await api.call("POST", "/api/projects/streamA/stream-ticket")).status, 401);
    assert.equal((await api.call("POST", "/api/projects/streamA/stream-ticket", "tok-eve")).status, 403);
    // Only the header counts on every other route as well.
    assert.equal((await fetch(`${api.base}/api/projects/streamA/state?token=tok-anna`)).status, 401);
  });

  test("a ticket is single use, bound to its project and valid for one minute", async () => {
    const s = await openStream(api, "streamA", "tok-anna");
    s.abort();
    assert.equal((await fetch(`${api.base}/api/projects/streamA/stream?ticket=${s.ticket}`)).status, 401);

    const other = (await api.call("POST", "/api/projects/streamA/stream-ticket", "tok-anna")).body.ticket;
    assert.equal((await fetch(`${api.base}/api/projects/streamB/stream?ticket=${other}`)).status, 401);

    const late = (await api.call("POST", "/api/projects/streamA/stream-ticket", "tok-anna")).body.ticket;
    clock += 61_000;
    assert.equal((await fetch(`${api.base}/api/projects/streamA/stream?ticket=${late}`)).status, 401);
  });

  test("an open stream ends when its session is logged out or the user is no longer a member", async () => {
    const ben = await openStream(api, "streamB", "tok-ben");
    const anna = await openStream(api, "streamB", "tok-anna");
    api.auth.logout("tok-ben");
    assert.ok(await ends(ben.reader), "Ben's stream ended with his session");

    api.store.mutate("streamB", (s) => ({ ...s, members: s.members.filter((m) => m.id !== "u-anna") }));
    assert.ok(await ends(anna.reader), "Anna's stream ended with her membership");
    await sleep(20);
    assert.deepEqual(api.store.presentIds("streamB"), []);
  });
});

describe("6. cost limits", () => {
  let api: TestApi;
  before(async () => {
    // The scripted answer takes a moment, like a real AI call.
    api = await startApi({ runner: { thinkMs: 300 } });
  });
  after(() => api.close());

  test("one open question at a time, capped count and text length", async () => {
    const id = "cost01";
    await reviewProject(api.store, id);
    assert.equal((await api.call("POST", `/api/projects/${id}/questions`, "tok-anna", { text: "Wo ist das Formular?" })).status, 200);
    const second = await api.call("POST", `/api/projects/${id}/questions`, "tok-ben", { text: "Und die Farben?" });
    assert.equal(second.status, 409);
    assert.match(second.body.error, /vorige Frage/);
    await waitFor(api.store, id, (s) => s.questions.every((q) => q.answer), "answer");
    assert.equal((await api.call("POST", `/api/projects/${id}/questions`, "tok-ben", { text: "Und die Farben?" })).status, 200);
    await waitFor(api.store, id, (s) => s.questions.every((q) => q.answer), "answer 2");

    assert.equal((await api.call("POST", `/api/projects/${id}/questions`, "tok-ben", { text: "x".repeat(LIMITS.textChars + 1) })).status, 400);
    api.store.mutate(id, (s) => ({ ...s, questions: Array.from({ length: LIMITS.questions }, (_, i) => ({ id: `q${i}`, by: "Anna", text: "?", at: 0, answer: "!" })) }));
    assert.equal((await api.call("POST", `/api/projects/${id}/questions`, "tok-ben", { text: "Noch eine?" })).status, 409);
  });

  test("feedback: capped count and text length", async () => {
    const id = "cost02";
    await reviewProject(api.store, id);
    assert.equal((await api.call("POST", `/api/projects/${id}/feedback`, "tok-anna", { text: "x".repeat(LIMITS.textChars + 1) })).status, 400);
    api.store.mutate(id, (s) => ({ ...s, feedback: Array.from({ length: LIMITS.feedback }, (_, i) => ({ id: `f${i}`, by: "Anna", text: "!", at: 0, iteration: 0 })) }));
    assert.equal((await api.call("POST", `/api/projects/${id}/feedback`, "tok-anna", { text: "Noch eine" })).status, 409);
  });

  test("a question cut off by a restart does not block new ones", async () => {
    const storage = new MemStorage();
    await storage.put("projects/cost03/project.json", JSON.stringify({ name: "X", phase: "review", iteration: 1, questions: [{ id: "q", by: "Anna", text: "?", at: 0 }] }));
    const s = (await new ProjectStore(storage).get("cost03"))!;
    assert.ok(s.questions[0]!.answer);
  });
});

describe("7. nginx on Elastic Beanstalk", () => {
  test("client_max_body_size covers the largest API body; the bundle ships .platform and agents", () => {
    const conf = readFileSync(join(REPO, "deploy/elasticbeanstalk/.platform/nginx/conf.d/elasticbeanstalk/body-size.conf"), "utf8");
    const m = /^\s*client_max_body_size\s+(\d+)([km]?)\s*;/im.exec(conf);
    assert.ok(m, "client_max_body_size is set");
    const bytes = Number(m[1]) * (m[2]?.toLowerCase() === "m" ? 1024 * 1024 : m[2]?.toLowerCase() === "k" ? 1024 : 1);
    assert.ok(bytes >= LIMITS.projectBodyBytes && bytes >= LIMITS.bodyBytes);
    const sse = readFileSync(join(REPO, "deploy/elasticbeanstalk/.platform/nginx/conf.d/elasticbeanstalk/sse.conf"), "utf8");
    assert.match(sse, /proxy_buffering\s+off/);
    assert.match(sse, /proxy_read_timeout\s+\d+s/);
    const bundle = readFileSync(join(REPO, "deploy/elasticbeanstalk/bundle.mjs"), "utf8");
    assert.match(bundle, /cpSync\(join\(here, "\.platform"\)/);
    assert.match(bundle, /"agents"/);
  });
});

describe("8. ticket edits during review", () => {
  let api: TestApi;
  before(async () => {
    api = await startApi();
  });
  after(() => api.close());

  test("a change to a reviewed ticket resets confirmations; in approved the version goes back to review", async () => {
    const id = "edit01";
    await reviewProject(api.store, id);
    await api.call("POST", `/api/projects/${id}/confirm`, "tok-anna");
    assert.deepEqual(api.store.peek(id).confirmed, ["u-anna"]);
    assert.equal((await api.call("PATCH", `/api/projects/${id}/tickets/t1`, "tok-ben", { title: "Startseite neu" })).status, 200);
    assert.deepEqual(api.store.peek(id).confirmed, []);
    assert.match(api.store.peek(id).events.at(-1)!.text, /Bestätigungen zurückgesetzt/);

    await api.call("POST", `/api/projects/${id}/confirm`, "tok-anna");
    await api.call("POST", `/api/projects/${id}/confirm`, "tok-ben");
    assert.equal(api.store.peek(id).phase, "approved");
    assert.equal((await api.call("DELETE", `/api/projects/${id}/tickets/t1`, "tok-ben")).status, 200);
    assert.equal(api.store.peek(id).phase, "review");
    assert.deepEqual(api.store.peek(id).confirmed, []);
  });

  test("an older iteration's ticket does not reopen the review", async () => {
    const id = "edit02";
    await reviewProject(api.store, id);
    api.store.mutate(id, (s) => ({ ...s, iteration: 2, tasks: [...s.tasks, reviewTicket(2, "t2")], confirmed: ["u-anna"] }));
    await api.call("PATCH", `/api/projects/${id}/tickets/t1`, "tok-ben", { priority: "hoch" });
    assert.deepEqual(api.store.peek(id).confirmed, ["u-anna"]);
  });
});

describe("9. feedback after a failed feedback-round plan", () => {
  test("Start plans the confirmed feedback even though people's tickets of the new iteration remain", async () => {
    let failPlan = true;
    const planPrompts: string[] = [];
    const ai = {
      label: "Fake",
      async complete(system: string, user: string) {
        if (system.includes("=== TICKET T1 ===")) {
          planPrompts.push(user);
          if (failPlan) throw new AgentError("Planung fehlgeschlagen (Test).");
          return "=== TICKET T1 ===\nTitel: Anmerkung umsetzen\nRolle: Frontend\nPriorität: hoch\n=== END ===";
        }
        if (system.includes("=== RESULT")) return "=== REPORT ===\nAlles gut.\n=== END ===";
        return "=== FILE index.html ===\n<!doctype html><title>Grün</title>\n=== END ===";
      },
    };
    const api = await startApi({ ai });
    try {
      const id = "fb01";
      await reviewProject(api.store, id);
      assert.equal((await api.call("POST", `/api/projects/${id}/feedback`, "tok-anna", { text: "Akzentfarbe bitte grün" })).status, 200);
      assert.equal((await api.call("POST", `/api/projects/${id}/tickets`, "tok-ben", { title: "Impressum", role: "frontend" })).status, 200);
      await api.call("POST", `/api/projects/${id}/confirm`, "tok-anna");
      await api.call("POST", `/api/projects/${id}/confirm`, "tok-ben");
      let s = await waitFor(api.store, id, (x) => x.phase === "setup" && !!x.error, "failed plan", true);
      assert.equal(s.iteration, 2);
      assert.deepEqual(s.tasks.filter((t) => t.iteration === 2).map((t) => t.createdBy), ["user"]);

      failPlan = false;
      assert.equal((await api.call("POST", `/api/projects/${id}/start`, "tok-anna")).status, 200);
      s = await waitFor(api.store, id, (x) => x.phase === "review" && x.iteration === 2, "build 2");
      assert.ok(s.tasks.some((t) => t.iteration === 2 && t.createdBy === "pm"), "the PM turned the feedback into tickets");
      assert.equal(planPrompts.length, 2);
      assert.match(planPrompts[1]!, /Akzentfarbe bitte grün/);
    } finally {
      await api.close();
    }
  });
});

describe("10. smaller fixes", () => {
  let api: TestApi;
  before(async () => {
    api = await startApi();
  });
  after(() => api.close());

  test("internal errors of a run never reach members; AI errors do", async () => {
    const leaky = await startApi({
      ai: {
        label: "Fake",
        async complete() {
          throw new Error("AccessDenied: arn:aws:s3:::geheimer-bucket/projects/x C:\\data\\projects");
        },
      },
    });
    try {
      await leaky.store.create("err01", { name: "Fehler", client: "", description: "x", context: [], team: [] }, member("tok-anna", "owner"));
      leaky.runner.plan("err01");
      const s = await waitFor(leaky.store, "err01", (x) => !!x.error, "error", true);
      assert.equal(s.error, INTERNAL_RUN_ERROR);
      assert.ok(!JSON.stringify(s).includes("arn:aws"), "no ARN in state or events");
    } finally {
      await leaky.close();
    }
  });

  test("upload names: a..b is a 400 or cleaned, never a 500; same slug never overwrites another upload", async () => {
    assert.equal(uploadName("a..b.md"), "a.b.md");
    assert.throws(() => uploadName("..."), /Dateiname/);
    const id = "up01";
    await reviewProject(api.store, id);
    assert.equal((await api.call("POST", `/api/projects/${id}/uploads`, "tok-anna", { name: "a..b.md", content: "x" })).status, 200);
    assert.equal((await api.call("POST", `/api/projects/${id}/uploads`, "tok-anna", { name: "...", content: "x" })).status, 400);
    await api.call("POST", `/api/projects/${id}/uploads`, "tok-anna", { name: "Karte.md", content: "Schnitzel" });
    await api.call("POST", `/api/projects/${id}/uploads`, "tok-anna", { name: "karte.md", content: "Strudel" });
    await api.call("POST", `/api/projects/${id}/uploads`, "tok-anna", { name: "Karte.md", content: "Schnitzel neu" });
    const docs = ((await api.call("GET", `/api/projects/${id}/brain`, "tok-anna")).body as { path: string; title: string; content: string }[]).filter((d) =>
      d.path.startsWith("uploads/karte"),
    );
    assert.deepEqual(docs.map((d) => [d.title, d.content]).sort(), [["Karte", "Schnitzel neu"], ["karte", "Strudel"]]);
  });

  test("unknown /api paths answer 404 JSON instead of the app's index.html", async () => {
    const { createServer } = await import("node:http");
    const handler = createApp({
      authApi: () => false,
      buildApi: () => false,
      serveStatic: (_req, res) => void res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html>"),
    });
    const server = createServer(handler);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      for (const path of ["/api/nope", "/api/projects/x", "/api"]) {
        const res = await fetch(base + path);
        assert.equal(res.status, 404, path);
        assert.match(res.headers.get("content-type") ?? "", /json/);
        assert.ok(((await res.json()) as { error: string }).error);
      }
      assert.equal((await fetch(base + "/projekt/abc")).status, 200, "client routes still get the app");
      assert.equal((await fetch(base + "/health")).status, 200);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test("the CSP of built sites blocks form submits and foreign framing", async () => {
    assert.match(SITE_CSP, /form-action 'none'/);
    assert.match(SITE_CSP, /frame-ancestors 'self'/);
    const id = "csp01";
    await reviewProject(api.store, id);
    await api.store.writeSite(id, [{ path: "index.html", content: "<!doctype html>" }]);
    const res = await fetch(`${api.base}/sites/${id}/index.html`);
    assert.equal(res.headers.get("content-security-policy"), SITE_CSP);
  });

  test("storage/index creates no storage at import", () => {
    assert.deepEqual(Object.keys(storageIndex), ["createStorage"]);
  });

  test("saves of one project never overlap: the newest state lands last", async () => {
    class SlowStorage extends MemStorage {
      puts = 0;
      override async put(key: string, data: Buffer | string) {
        // The first write of project.json is slow, the later ones fast.
        if (key.endsWith("project.json") && this.puts++ === 1) await sleep(80);
        return super.put(key, data);
      }
    }
    const storage = new SlowStorage();
    const store = new ProjectStore(storage);
    await store.create("save01", { name: "A", client: "", description: "x", context: [], team: [] }, member("tok-anna", "owner"));
    store.mutate("save01", (s) => ({ ...s, name: "alt" }));
    const first = store.persist("save01");
    store.mutate("save01", (s) => ({ ...s, name: "neu" }));
    const second = store.persist("save01");
    await Promise.all([first, second]);
    assert.equal(JSON.parse(storage.data.get("projects/save01/project.json")!.toString()).name, "neu");
  });

  test("FsStorage writes atomically: concurrent writes leave valid JSON and no temp files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ensemble-fs-"));
    try {
      const fs = new FsStorage(dir);
      await Promise.all(Array.from({ length: 12 }, (_, i) => fs.put("projects/p/project.json", JSON.stringify({ i, pad: "x".repeat(100_000 + i) }))));
      const parsed = JSON.parse(await readFile(join(dir, "projects/p/project.json"), "utf8")) as { i: number };
      assert.ok(parsed.i >= 0 && parsed.i < 12);
      assert.deepEqual(await readdir(join(dir, "projects/p")), ["project.json"]);
      assert.deepEqual(await fs.list("projects/p"), ["project.json"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("brain entries carry updatedAt; PUT stores source when given and keeps it otherwise", async () => {
    const id = "brain01";
    await reviewProject(api.store, id);
    const before = Date.now();
    const put = await api.call("PUT", `/api/projects/${id}/brain`, "tok-anna", { title: "Slack-Verlauf", content: "a", source: "Slack" });
    const entry = (put.body.brain as { path: string; title: string; source?: string; updatedAt?: number }[]).find((b) => b.title === "Slack-Verlauf")!;
    assert.equal(entry.source, "Slack");
    assert.ok(entry.updatedAt! >= before);
    await sleep(5);
    const again = await api.call("PUT", `/api/projects/${id}/brain`, "tok-anna", { path: entry.path, title: "Slack-Verlauf", content: "b" });
    const next = (again.body.brain as { path: string; source?: string; updatedAt?: number }[]).find((b) => b.path === entry.path)!;
    assert.equal(next.source, "Slack");
    assert.ok(next.updatedAt! > entry.updatedAt!);
  });

  test("history keeps the newest versions only", async () => {
    const storage = new MemStorage();
    const store = new ProjectStore(storage);
    await store.create("hist01", { name: "H", client: "", description: "x", context: [], team: [] }, member("tok-anna", "owner"));
    await store.writeSite("hist01", [{ path: "index.html", content: "x" }]);
    const n = LIMITS.historyVersions + 2;
    for (let v = 1; v <= n; v++) await store.snapshotSite("hist01", v);
    const versions = new Set((await storage.list("projects/hist01/history/")).map((k) => k.split("/")[0]));
    assert.equal(versions.size, LIMITS.historyVersions);
    assert.ok(!versions.has("v1") && !versions.has("v2") && versions.has(`v${n}`));
  });

  test("agent prompts read brain documents from storage once, then from memory, updated on write", async () => {
    const storage = new MemStorage();
    const store = new ProjectStore(storage);
    await store.create("cache01", { name: "C", client: "", description: "x", context: [{ title: "Regel", content: "1–6 direkt" }], team: [] }, member("tok-anna", "owner"));
    await store.brainForPrompt("cache01");
    storage.reads.length = 0;
    await store.brainForPrompt("cache01");
    assert.deepEqual(storage.reads.filter((k) => k.includes("/brain/")), []);
    await store.putBrain("cache01", { path: "kontext/regel.md", title: "Regel", kind: "context", content: "1–8 direkt" });
    const docs = await store.brainForPrompt("cache01");
    assert.equal(docs.find((d) => d.path === "kontext/regel.md")!.content, "1–8 direkt");
    assert.deepEqual(storage.reads.filter((k) => k.includes("/brain/")), []);
    const big = "y".repeat(50_000);
    await store.putBrain("cache01", { path: "kontext/gross.md", title: "Groß", kind: "context", content: big });
    assert.ok((await store.brainForPrompt("cache01")).find((d) => d.path === "kontext/gross.md")!.content.length < big.length);
  });
});
