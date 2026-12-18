import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./_loader.mjs";

const { execute, lookup, BoardRefusal } = await load("features/voice/commands.ts");
const create = { action: "create", title: "Test", priority: "high", role: "frontend", assignee: "frontend" };

/** A small board as toProject delivers it: one agent per role, two people. */
function project() {
  return {
    id: "p1", name: "Bistro Wien", client: "Frau Huber", description: "", createdAt: 0, brain: [], questions: [], log: [], customer: [],
    agents: [
      { id: "a0", role: "pm", name: "Pia", status: "idle", files: [] },
      { id: "a1", role: "frontend", name: "Finn", status: "working", files: [] },
      { id: "a2", role: "backend", name: "Bea", status: "idle", files: [] },
      { id: "a3", role: "qa", name: "Quinn", status: "idle", files: [] },
    ],
    members: [{ id: "u1", name: "Anna", color: "#000" }, { id: "u2", name: "Ben", color: "#000" }],
    tickets: [{ id: "t1", key: "BIS-1", title: "Buchungsformular", description: "1–6 direkt", role: "frontend",
      priority: "mittel", status: "backlog", createdBy: "pm", dependsOn: [] }],
  };
}

/** In-memory server: applies the calls like the real one would, records them, and refuses when told to. */
function fakeBoard(start, refuse = null) {
  const calls = [];
  let p = start;
  let n = p.tickets.length;
  const agentOf = id => p.agents.find(a => a.id === id);
  return {
    calls,
    get project() { return p; },
    latest: () => p,
    async createTicket(input) {
      calls.push(["create", input]);
      if (refuse !== null) return refuse;
      const agent = input.agentId ? agentOf(input.agentId) : undefined;
      const ticket = { id: "new" + ++n, key: "BIS-" + n, title: input.title, description: input.description ?? "",
        role: agent?.role ?? input.role, priority: input.priority ?? "mittel", status: "backlog", createdBy: "user", dependsOn: [],
        ...(agent ? { assignee: { kind: "agent", id: agent.id } } : {}) };
      p = { ...p, tickets: [...p.tickets, ticket] };
      return null;
    },
    async updateTicket(id, patch) {
      calls.push(["update", id, patch]);
      if (refuse !== null) return refuse;
      p = { ...p, tickets: p.tickets.map(t => {
        if (t.id !== id) return t;
        const { agentId, ...rest } = patch;
        const next = { ...t, ...rest };
        if (agentId === null) delete next.assignee;
        else if (agentId) next.assignee = { kind: "agent", id: agentId }, next.role = agentOf(agentId).role;
        return next;
      }) };
      return null;
    },
  };
}

test("create and assign immediately, reject repeated creation", async () => {
  const board = fakeBoard(project());
  const { result, ticketId } = await execute(board.project, "Anna", create, board);
  assert.deepEqual(board.calls, [["create", { title: "Test", role: "frontend", priority: "hoch", agentId: "a1" }]]);
  assert.equal(board.project.tickets.length, 2);
  assert.equal(result.priority, "hoch");
  assert.equal(result.assignee, "Finn");
  assert.equal(result.key, "BIS-2");
  assert.equal(result.changed, true);
  assert.equal(lookup(board.project, "Anna", ticketId, result.key).selection, result.key);
  await assert.rejects(execute(board.project, "Anna", create, board), /already exists/);
  await assert.rejects(execute(board.project, "Anna", { ...create, title: "  test " }, board), /already exists on BIS-2/);
  assert.equal(board.calls.length, 1);
});

test("spoken role variants resolve only to a unique agent", async () => {
  const p = project();
  for (const assignee of ["FrontendAgent", "Frontend-Agent", "the front end agent", "Front-End Agent", "frontend_agent", "Frontend‑Agent", "finn"]) {
    const board = fakeBoard(p);
    await execute(p, "Anna", { ...create, assignee }, board);
    assert.equal(board.calls[0][1].agentId, "a1", assignee);
  }
  p.agents.push({ ...p.agents[1], name: "Alex", id: "another" });
  await assert.rejects(execute(p, "Anna", { ...create, assignee: "the front end agent" }, fakeBoard(p)), /ambiguous/);
});

test("sequential edits, reassignment and status changes share the same ticket", async () => {
  const board = fakeBoard(project());
  const { result: { key } } = await execute(board.project, "Anna", create, board);
  for (const action of [{ action: "assign", assignee: "backend" }, { action: "priority", priority: "low" },
    { action: "edit", description: "New text", title: "Fix", role: "qa" }, { action: "move", status: "qa" }]) {
    await execute(board.project, "Anna", { ...action, key }, board);
  }
  const t = board.project.tickets.at(-1);
  assert.equal(t.key, key);
  assert.equal(t.title, "Fix");
  assert.equal(t.description, "New text");
  assert.equal(t.role, "qa");
  assert.equal(t.priority, "niedrig");
  assert.equal(t.status, "qa");
  assert.deepEqual(board.calls.slice(1).map(c => c[2]), [{ agentId: "a2" }, { priority: "niedrig" },
    { title: "Fix", description: "New text", role: "qa" }, { status: "qa" }]);

  const noOp = await execute(board.project, "Anna", { key, action: "priority", priority: "low" }, board);
  assert.equal(noOp.result.changed, false);
  assert.equal(board.calls.length, 5);
  const unassigned = await execute(board.project, "Anna", { key, action: "assign", assignee: "none" }, board);
  assert.deepEqual(board.calls.at(-1), ["update", t.id, { agentId: null }]);
  assert.equal(unassigned.result.assignee, null);
  assert.equal(board.project.tickets.at(-1).assignee, undefined);
});

test("success is reported only after the server accepted; its refusal goes back to the agent", async () => {
  const p = project();
  const board = fakeBoard(p, "Während die Agenten arbeiten, sind Tickets gesperrt.");
  for (const command of [create, { key: "BIS-1", action: "priority", priority: "high" }, { key: "BIS-1", action: "move", status: "doing" }]) {
    const error = await execute(p, "Anna", command, board).then(() => null, e => e);
    assert.ok(error instanceof BoardRefusal);
    assert.match(error.message, /^The board refused the change\. Reason: Während/);
    assert.equal(error.reason, "Während die Agenten arbeiten, sind Tickets gesperrt.");
  }
  assert.equal(board.calls.length, 3);
  assert.equal(board.project, p);
  const silent = await execute(p, "Anna", create, fakeBoard(p, "")).then(() => null, e => e);
  assert.equal(silent.message, "The board refused the change.");
});

test("lookup scopes the selection, lists agents and only exposes a small summary", () => {
  const p = project();
  const t = p.tickets[0];
  const result = lookup(p, "Anna", t.id, t.key);
  assert.equal(result.selection, t.key);
  assert.equal(result.tickets.length, 1);
  assert.ok(!("description" in result.tickets[0]));
  assert.ok(!("customer" in result));
  assert.deepEqual(result.assignees.map(a => a.name), ["Pia", "Finn", "Bea", "Quinn"]);
  assert.equal(result.assignees[1].status, "working");
});

test("unsupported changes, approval, people, invalid values and ambiguous agents are rejected without a server call", async () => {
  const p = project();
  const key = p.tickets[0].key;
  p.agents.push({ ...p.agents[1], id: "another", name: "Alex" });
  const board = fakeBoard(p);
  const cases = [
    [{ ...create, assignee: "frontend" }, /ambiguous/],
    [{ key, action: "delete" }, /Unsupported/],
    [{ key, action: "approve" }, /Unsupported/],
    [{ key, action: "move", status: "done" }, /Approval requires a human/],
    [{ ...create, title: " " }, /Invalid/],
    [{ ...create, role: "admin", assignee: "" }, /Unknown role/],
    [{ ...create, assignee: "absent" }, /Unknown or ambiguous/],
    [{ ...create, priority: "__proto__" }, /Invalid/],
    [{ ...create, priority: "urgent" }, /Choose high, medium or low/],
    [{ ...create, priority: "toString" }, /Choose high, medium or low/],
    [{ ...create, assignee: "Bea" }, /works as backend/],
    [{ action: "assign", key: "NOT-42", assignee: "Bea" }, /No unique ticket/],
    [{ action: "assign", key, assignee: "me" }, /only be assigned to agents/],
    [{ action: "assign", key, assignee: "Ben" }, /only be assigned to agents/],
    [{ action: "assign", key, assignee: "anna" }, /only be assigned to agents/],
    [{ ...create, assignee: "me" }, /only be assigned to agents/],
    [{ action: "rename", agent: "Bea", name: "Bob" }, /not supported/],
  ];
  for (const [command, error] of cases) await assert.rejects(execute(p, "Anna", command, board), error, JSON.stringify(command));
  assert.equal(board.calls.length, 0);
});
