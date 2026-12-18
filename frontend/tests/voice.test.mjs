import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  configFile: false, appType: "custom", server: { middlewareMode: true, hmr: false, watch: null },
  esbuild: { jsx: "automatic" },
});
after(() => server.close());
const { demoProject } = await server.ssrLoadModule("/src/demo/seed.ts");
const { execute, lookup } = await server.ssrLoadModule("/src/features/voice/commands.ts");
const create = { action: "create", title: "Test", priority: "high", role: "frontend", assignee: "frontend" };

test("create and assign immediately, reject repeated creation", () => {
  const p = demoProject();
  const {next, result, ticketId} = execute(p, "Test", create);
  assert.equal(next.tickets.length, p.tickets.length + 1);
  assert.equal(result.priority, "hoch");
  assert.equal(next.tickets.at(-1).assignee.id, p.agents.find(a => a.role === "frontend").id);
  assert.equal(next.log.at(-1).who, "Test");
  assert.equal(lookup(next, "Test", ticketId, result.key).selection, result.key);
  assert.throws(() => execute(next, "Test", create), /already exists/);
});

test("spoken role variants resolve only to a unique agent on the Bistro board", () => {
  const p = demoProject();
  const agent = p.agents.find(a => a.role === "frontend");
  for (const assignee of ["FrontendAgent", "Frontend-Agent", "the front end agent", "Front-End Agent", "frontend_agent", "Frontend‑Agent"]) {
    const { next } = execute(p, "Demo", { ...create, assignee });
    assert.deepEqual(next.tickets.at(-1).assignee, { kind: "agent", id: agent.id });
  }
  p.agents.push({...agent, name: "Alex", id: "another"});
  assert.throws(() => execute(p, "Demo", { ...create, assignee: "the front end agent" }), /ambiguous/);
});

test("sequential edits, reassignment, release and status changes share the same ticket", () => {
  const { next, result: { key } } = execute(demoProject(), "Test", create);
  const updated = [
    {action: "assign", assignee: "me"}, {action: "priority", priority: "low"},
    {action: "edit", description: "New text", title: "Fix", role: "qa"},
    {action: "move", status: "qa"}
  ].reduce((p, action) => execute(p, "Test", { ...action, key }).next, next);
  const t = updated.tickets.at(-1);
  assert.equal(t.key, key);
  assert.equal(t.title, "Fix");
  assert.equal(t.description, "New text");
  assert.equal(t.role, "qa");
  assert.equal(t.assignee.id, "Test");
  assert.equal(t.priority, "niedrig");
  assert.equal(t.status, "qa");
  const noOp = execute(updated, "Test", { key, action:"priority", priority:"low" });
  assert.equal(noOp.next, updated);
  assert.equal(noOp.result.changed, false);
  const unassigned = execute(updated, "Test", {key, action:"assign", assignee:"none"});
  assert.equal(unassigned.next.tickets.at(-1).assignee, undefined);
});

test("agent rename keeps existing ticket references", () => {
  const { next, ticketId } = execute(demoProject(), "Test", create);
  const renamed = execute(next, "Test", {action: "rename", agent: "frontend", name: "Alex"});
  assert.equal(lookup(renamed.next, "Test", ticketId, "Test").tickets.find(t => t.title === "Test").assignee, "Alex");
});

test("lookup scopes the selection and only exposes a small summary", () => {
  const p = demoProject();
  const t = p.tickets[0];
  const result = lookup(p, "Demo", t.id, t.key);
  assert.equal(result.selection, t.key);
  assert.equal(result.tickets.length, 1);
  assert.ok(!("description" in result.tickets[0]));
  assert.ok(!("customer" in result));
});

test("unsupported changes, release, invalid values and ambiguous people are rejected", () => {
  const p = demoProject();
  const key = p.tickets[0].key;
  p.agents.push({...p.agents.find(a => a.role === "frontend"), id:"another"});
  for (const command of [create, {key, action:"delete"}, {key,action:"approve"},
    {key, action:"move", status:"done"}, {...create, title:" "},
    {...create, role:"admin"}, {...create, assignee:"absent"}, {...create, priority:"__proto__"},
    {action:"assign", key:"NOT-42", assignee:"me"}]) {
    assert.throws(() => execute(p, "Test", command));
  }
});
