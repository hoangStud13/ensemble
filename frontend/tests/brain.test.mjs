import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  configFile: false, appType: "custom", server: { middlewareMode: true, hmr: false, watch: null },
  esbuild: { jsx: "automatic" },
});
after(() => server.close());
const load = name => server.ssrLoadModule("/src/" + name);
const { demoProject, upgradeDemo } = await load("demo/seed.ts");
const { mockConnector } = await load("demo/mockConnector.ts");
const { compileWiki, buildGraph, agentContext, wikiFilename, backlinks } = await load("features/brain/ontology.ts");
const { wikiFiles } = await load("features/brain/wiki.ts");
const { objectGraph } = await load("features/brain/objects.ts");
const { answerQuestion, simulateTick } = await load("features/board/logic.ts");

const options = { tags: false, missing: false, mentions: false, hidden: new Set() };

test("Object map shows typed business relationships once and links confirmed answers", () => {
  const project = demoProject();
  const q = project.questions[0];
  const docs = compileWiki(answerQuestion(project, q.id, q.options[1], "Anna"));
  const { nodes, edges } = objectGraph(docs, options);
  const title = id => nodes.find(n => n.id === id).title;
  const facts = edges.map(e => [title(e.source), e.rel, title(e.target)].join(" "));
  assert.ok(facts.includes("Bistro Wien beauftragt Online-Reservierung"));
  assert.ok(facts.includes("Reservierungs-Widget wendet an Buchungsregel"));
  assert.equal(facts.filter(f => f === "Online-Reservierung umgesetzt durch Reservierungs-Widget").length, 1);
  assert.ok(facts.includes(q.options[1] + " erwähnt Buchungsregel"));
  assert.ok(!nodes.some(n => n.page?.source));
  assert.ok(objectGraph(docs, { ...options, mentions: true }).nodes.some(n => n.page?.source));
});

test("Rule table generates separate conditions at 6/7 and 12/13 and retains its origin", () => {
  const docs = compileWiki(demoProject());
  const { nodes, edges } = objectGraph(docs, options);
  const rule = docs.find(d => d.type === "regel");
  for (const [label, expected] of [["1–6 Gäste", "Direkt buchen"], ["7–12 Gäste", "Anfrage senden"], ["ab 13 Gäste", "Telefonnummer anzeigen"]]) {
    const edge = edges.find(e => e.source === rule.doc.id && e.rel === label);
    const outcome = nodes.find(n => n.id === edge.target);
    assert.equal(outcome.title, expected);
    assert.equal(outcome.page, rule);
  }
  assert.ok(!objectGraph(docs, { ...options, hidden: new Set(["regel"]) }).nodes.some(n => n.kind === "value"));
});

test("Keep old demo edits and add missing linked pages once", () => {
  const p = demoProject();
  p.brain = p.brain.filter(d => ["Angebot v1", "Buchungsregel", "Kickoff-Meeting"].includes(d.title));
  p.brain[0].content = "Eigene Änderung";
  const updated = upgradeDemo(p);
  assert.equal(updated.brain[0].content, "Eigene Änderung");
  assert.equal(upgradeDemo(updated), updated);
  assert.ok(buildGraph(compileWiki(updated), false).edges.some(e => e.rel === "erfüllt"));
});

test("Mock and team input connect to actual pages without confirming a decision", () => {
  const p = demoProject();
  const { source, doc } = mockConnector("slack");
  p.sources.push(source);
  p.brain.push(doc, { id: "team", title: "Test", content: "Frau Huber prüft die Buchungsregel." });
  const docs = compileWiki(p);
  const rule = docs.find(d => d.doc.title === "Buchungsregel");
  assert.equal(rule.type, "regel");
  const incoming = backlinks(docs, rule);
  for (const id of [doc.id, "team"]) {
    assert.ok(incoming.some(x => x.from.doc.id === id && x.rel === "erwähnt"));
  }
  assert.ok(!docs.some(d => d.doc.decision));
  assert.ok(rule.relations.some(r => r.rel === "gilt_für" && r.target === "Reservierungs-Widget"));
});

test("First valid answer appears in all four roles and in the exported wiki", () => {
  const p = demoProject();
  const q = p.questions[0];
  assert.equal(answerQuestion(p, q.id, "invalid", "A"), p);
  const next = answerQuestion(p, q.id, q.options[0], "A");
  assert.equal(answerQuestion(next, q.id, q.options[1], "B"), next);
  const docs = compileWiki(next);
  const decision = docs.find(d => d.doc.decision);
  assert.ok(decision.relations.some(r => r.target === "Buchungsregel"));
  for (const a of p.agents) {
    assert.equal(agentContext(docs, a.role, p.tickets[3])[0], decision);
  }
  const file = "wiki/" + wikiFilename(decision);
  assert.ok(simulateTick(next).agents.find(a => a.id === q.agentId).files.includes(file));
  const files = wikiFiles(next, docs);
  assert.ok(files[file].includes(q.options[0]));
  assert.ok(files["wiki/index.md"].includes(wikiFilename(decision)));
  assert.match(files[file], /x-ensemble-confirmed: true/);
});

test("OKF titles, links, original sources and custom properties survive export", () => {
  const p = demoProject();
  p.brain = [
    { id: "a", path: "a.md", title: "a", original: "Rohtext", content: "---\ntype: regel\ntitle: Vorgabe\nx-team: Test\n---\n[Quelle](./input.md)" },
    { id: "b", path: "input.md", title: "Beleg", content: "Text" },
  ];
  const docs = compileWiki(p);
  assert.equal(docs[0].doc.title, "Vorgabe");
  assert.ok(buildGraph(docs, false).edges.some(e => e.source === "a" && e.target === "b"));
  const files = wikiFiles(p, docs);
  assert.equal(files["raw/page-a.md.txt"], "Rohtext");
  assert.match(files["wiki/page-a.md"], /x-team: Test/);
  assert.match(files["wiki/page-a.md"], /\[Quelle\]\(page-b.md\)/);
});

test("Fenced example data never creates open requirements or rules", () => {
  const p = demoProject();
  const profile = p.brain.find(d => d.path === "kundenprofil.md");
  assert.ok(profile.content.includes("Anna Huber"));
  assert.ok(!profile.content.includes('"task":'));
  p.brain.push({
    id: "sample", title: "Payload",
    content: ['```json', '{"example":"Ab 42 Gästen muss ein Bonus gewährt werden."}', '```'].join("\n"),
  });
  assert.ok(!compileWiki(p).some(d => d.derived && d.doc.title.includes("Bonus")));
});
