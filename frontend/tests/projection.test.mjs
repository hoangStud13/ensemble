import assert from "node:assert/strict";
import { test } from "node:test";
import { brainFiles, buildState, load } from "./_loader.mjs";

const { toProject, memberColor, brainIndexKey } = await load("lib/build.tsx");
const live = await load("features/board/live.ts");

const local = { customer: [{ id: "m1", from: "Huber", at: 1, text: "Hi" }], customerContacts: [{ id: "c" }], demo: true };
const state = buildState();
const p = toProject(state, brainFiles(state), local);

test("ids and basic fields equal the server's", () => {
  assert.equal(p.id, "p1");
  assert.deepEqual(p.tickets.map(t => t.id), state.tasks.map(t => t.id));
  assert.deepEqual(p.agents.map(a => a.id), state.team.map(a => a.id));
  assert.deepEqual(p.questions.map(q => q.id), ["d1", "d2"]);
  assert.deepEqual(p.brain.map(b => b.id), state.brain.map(b => b.path));
  assert.equal(p.name, "Bistro Wien");
});

test("ticket status, assignee and dependencies are carried over", () => {
  assert.deepEqual(p.tickets.map(t => t.status), ["backlog", "doing", "qa", "review", "done"]);
  assert.equal(p.tickets[0].assignee, undefined);
  assert.deepEqual(p.tickets[1].assignee, { kind: "agent", id: "a1" });
  assert.deepEqual(p.tickets[2].dependsOn, ["t1"]);
  assert.equal(p.tickets[2].report, "Alle Tests grün");
});

test("agent status maps working/waiting and folds done into idle", () => {
  assert.deepEqual(p.agents.map(a => a.status), ["idle", "working", "waiting", "idle"]);
  assert.equal(p.agents[1].step, "Baut Formular");
  assert.deepEqual(p.agents[1].files, ["index.html"]);
});

test("decisions become questions; the answer keeps who and when", () => {
  const [answered, open] = p.questions;
  assert.equal(answered.answer.by, "Ben");
  assert.equal(answered.answer.option, "Telefon");
  assert.equal(typeof answered.answer.at, "number");
  assert.equal(answered.ticketId, "t2");
  assert.equal(open.answer, undefined);
  assert.equal(open.ticketId, "");
});

test("events map to log kinds; agent messages keep from/to with team becoming human", () => {
  const byEvent = Object.fromEntries(p.log.map(l => [l.event, l]));
  assert.equal(byEvent.message.kind, "agent");
  assert.equal(byEvent.task.kind, "agent");
  assert.equal(byEvent.file.kind, "agent");
  assert.equal(byEvent.system.kind, "agent");
  assert.equal(byEvent.feedback.kind, "antwort");
  assert.equal(byEvent.decision.kind, "antwort");
  assert.equal(byEvent.confirm.kind, "freigabe");
  assert.equal(byEvent.approval.kind, "freigabe");
  assert.equal(byEvent.approval.who, "Anna");
  assert.equal(byEvent.message.from, "a1");
  assert.equal(byEvent.message.to, "a3");
  assert.equal(byEvent.message.who, "Finn");
  assert.equal(byEvent.task.from, "a0");
  assert.equal(byEvent.task.to, "human");
  assert.equal(byEvent.task.ticketId, "t1");
  assert.equal(byEvent.system.who, "System");
  assert.equal(byEvent.system.from, undefined);
  assert.equal(byEvent.feedback.who, "Anna");
});

test("a task event from a person is an assignment; from an agent or the system it stays an agent entry", () => {
  const s = buildState();
  const ev = (id, from) => ({ id, at: 1, kind: "task", from, ticketId: "t1", text: id });
  s.events = [ev("person", "Ben"), ev("agent", "a0"), ev("sys", "system")];
  const kinds = Object.fromEntries(toProject(s, [], local).log.map(l => [l.id, l.kind]));
  assert.deepEqual(kinds, { person: "zuweisung", agent: "agent", sys: "agent" });
});

test("an unknown event kind falls back to an agent entry", () => {
  const s = buildState();
  s.events = [{ id: "x", at: 1, kind: "something-new", from: "system", text: "?" }];
  assert.equal(toProject(s, [], local).log[0].kind, "agent");
});

test("members get an online flag from present (user ids) and a stable colour", () => {
  assert.deepEqual(p.members.map(m => [m.name, m.online, m.role]), [["Anna", true, "owner"], ["Ben", false, "member"]]);
  const byName = toProject({ ...state, present: ["Anna"] }, [], local);
  assert.equal(byName.members[0].online, false, "names in present do not count, only ids");
  assert.equal(p.members[0].avatar, 2);
  assert.equal(p.members[0].color, memberColor("Anna"));
  assert.match(memberColor("Ben"), /^#[0-9a-f]{6}$/);
});

test("brain docs carry content, kind, decision flag and the server's source", () => {
  const rule = p.brain.find(b => b.title === "Buchungsregel");
  assert.ok(rule.content.includes("ab 13"));
  assert.equal(rule.source, "Gmail");
  assert.equal(rule.sourceId, undefined);
  assert.equal(rule.decision, false);
  assert.equal(p.brain.find(b => b.kind === "decision").decision, true);
  const empty = toProject(state, [], { customer: [] });
  assert.equal(empty.brain[0].content, "");
});

test("the brain is fetched again when a document's content changes under the same path", () => {
  const before = brainIndexKey(state);
  const edited = { brain: state.brain.map((b, i) => (i === 0 ? { ...b, updatedAt: (b.updatedAt ?? 0) + 1 } : b)) };
  assert.notEqual(brainIndexKey(edited), before);
  assert.equal(brainIndexKey({ brain: state.brain.map(b => ({ ...b })) }), before);
});

test("local-only parts pass through untouched", () => {
  assert.equal(p.customer, local.customer);
  assert.equal(p.customerContacts, local.customerContacts);
  assert.equal("sources" in p, false);
  assert.equal(p.demo, true);
});

test("live helpers: sorting, blockers, labels", () => {
  const sorted = [...state.tasks].sort(live.byPriority).map(t => t.priority);
  assert.deepEqual(sorted, ["hoch", "hoch", "mittel", "mittel", "niedrig"]);
  assert.deepEqual(live.blockersOf(state.tasks[2], state.tasks).map(t => t.id), ["t1"]);
});

test("live helpers: blockers ignore finished and unknown tickets", () => {
  const tasks = state.tasks;
  assert.deepEqual(live.blockersOf(tasks[4], tasks).map(t => t.id), ["t3"]);
  assert.deepEqual(live.blockersOf({ ...tasks[4], dependsOn: ["gone"] }, tasks), []);
  assert.deepEqual(live.blockersOf({ ...tasks[4], dependsOn: [] }, tasks), []);
  const done = tasks.map(t => ({ ...t, status: "done" }));
  assert.deepEqual(live.blockersOf(done[4], done), []);
});

test("live helpers: agent lookup, open decision, locking, labels", () => {
  assert.equal(live.agentOnTask(state.tasks[1], state.team).id, "a1");
  assert.equal(live.agentOnTask(state.tasks[2], state.team).id, "a2"); // waiting counts
  assert.equal(live.agentOnTask(state.tasks[0], state.team), undefined);
  assert.equal(live.openDecisionOf("a1", state.decisions).id, "d2");
  assert.equal(live.openDecisionOf("a2", state.decisions), undefined); // answered
  assert.equal(live.isLocked("planning"), true);
  assert.equal(live.isLocked("building"), true);
  for (const ph of ["setup", "review", "approved", undefined]) assert.equal(live.isLocked(ph), false);
  assert.equal(live.PHASE_LABEL.building, "Umsetzung");
  assert.equal(live.AGENT_STATE_LABEL.waiting, "Wartet auf Antwort");
  assert.equal(live.agentClass({ status: "done" }), "agent--idle");
  assert.equal(live.agentClass({ status: "working" }), "agent--working");
  assert.equal(live.endpoint("team"), "human");
  assert.equal(live.endpoint("a1"), "a1");
});

test("live helpers: message kinds follow the roles", () => {
  const t = state.team; // a0 pm, a1 frontend, a2 backend, a3 qa
  const ev = (kind, from, to) => ({ id: "x", at: 0, kind, from, to, text: "" });
  assert.equal(live.msgKind(t, ev("decision", "Anna", "a1")), "answer");
  assert.equal(live.msgKind(t, ev("message", "a1", "team")), "review");
  assert.equal(live.msgKind(t, ev("message", "a3", "a1")), "return");
  assert.equal(live.msgKind(t, ev("message", "a1", "a3")), "handoff");
  assert.equal(live.msgKind(t, ev("message", "a0", "a1")), "delegate");
  assert.equal(live.isMessage(ev("message", "a1", "a3")), true);
  assert.equal(live.isMessage(ev("message", "a1")), false);
  assert.equal(live.isMessage(ev("task", "a1", "a3")), false);
});
