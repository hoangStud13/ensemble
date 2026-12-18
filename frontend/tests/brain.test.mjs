import assert from "node:assert/strict";
import { test } from "node:test";
import { brainFiles, buildState, load } from "./_loader.mjs";

const { toProject } = await load("lib/build.tsx");
const { demoProjectInput } = await load("demo/seed.ts");
const { compileWiki, buildGraph, wikiFilename, backlinks } = await load("features/brain/ontology.ts");
const { wikiFiles } = await load("features/brain/wiki.ts");
const { objectGraph } = await load("features/brain/objects.ts");

const options = { tags: false, missing: false, mentions: false, hidden: new Set() };
const project = () => {
  const s = buildState();
  return toProject(s, brainFiles(s), { customer: [] });
};

test("Server documents compile to typed pages; decision kind is a confirmed decision", () => {
  const docs = compileWiki(project());
  const rule = docs.find(d => d.doc.title === "Buchungsregel");
  assert.equal(rule.type, "regel");
  const decision = docs.find(d => d.doc.decision);
  assert.equal(decision.type, "entscheidung");
  assert.equal(decision.doc.path, "decisions/d1.md");
  assert.ok(docs.some(d => d.doc.title === "Notizen" && !d.doc.decision));
  assert.ok(docs.some(d => d.doc.id === "project" && d.generated));
});

test("Relations resolve and the graph links documents without dangling nodes", () => {
  const docs = compileWiki(project());
  const rule = docs.find(d => d.doc.title === "Buchungsregel");
  assert.ok(rule.relations.some(r => r.rel === "gilt_für" && r.target === "Notizen"));
  const { nodes, edges } = buildGraph(docs, false);
  assert.ok(edges.some(e => e.source === rule.doc.id && e.target === "agent/notes.md" && e.rel === "gilt_für"));
  assert.ok(!nodes.some(n => n.kind === "missing"));
  assert.ok(backlinks(docs, docs.find(d => d.doc.title === "Notizen")).some(b => b.from === rule));
});

test("Object map turns the rule table into cases at 6/7 and 12/13", () => {
  const docs = compileWiki(project());
  const { nodes, edges } = objectGraph(docs, options);
  const rule = docs.find(d => d.doc.title === "Buchungsregel");
  for (const [label, expected] of [["1–6 Gäste", "Direkt buchen"], ["7–12 Gäste", "Anfrage senden"], ["ab 13 Gäste", "Telefonnummer anzeigen"]]) {
    const edge = edges.find(e => e.source === rule.doc.id && e.rel === label);
    assert.equal(nodes.find(n => n.id === edge.target).title, expected);
  }
  assert.ok(!objectGraph(docs, { ...options, hidden: new Set(["regel"]) }).nodes.some(n => n.kind === "value"));
});

test("Answered Rückfrage appears as confirmed answer in the object map", () => {
  const { nodes } = objectGraph(compileWiki(project()), options);
  const answer = nodes.find(n => n.title === "Telefon");
  assert.ok(answer);
  assert.equal(answer.detail, "Bestätigte Antwort");
});

test("Exported wiki marks the decision confirmed and keeps originals", () => {
  const p = project();
  const docs = compileWiki(p);
  const decision = docs.find(d => d.doc.decision);
  const files = wikiFiles(p, docs);
  const file = "wiki/" + wikiFilename(decision);
  assert.match(files[file], /x-ensemble-confirmed: true/);
  assert.ok(files[file].includes("Telefon"));
  assert.ok(files["wiki/index.md"].includes(wikiFilename(decision)));
  assert.ok(files["log.md"].includes("Ereignis task"));
  const rule = docs.find(d => d.doc.title === "Buchungsregel");
  assert.ok(files["raw/" + wikiFilename(rule) + ".txt"].includes("Direkt buchen"));
  assert.match(files["wiki/" + wikiFilename(rule)], /x-ensemble-confirmed: false/);
});

test("OKF titles, links, original sources and custom properties survive export", () => {
  const p = project();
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

test("Demo input carries the booking rule document and mentions the rule", () => {
  const input = demoProjectInput();
  const rule = input.context.find(d => d.title === "Buchungsregel");
  assert.ok(rule, "context has Buchungsregel");
  for (const s of ["1–6", "7–12", "ab 13"]) {
    assert.ok(rule.content.includes(s), "rule doc has " + s);
    assert.ok(input.description.includes(s), "description has " + s);
  }
  assert.ok(input.description.includes("Buchungsregel"));
  // The customer profile is a fixture for the "Kunde" tab: its JSON block never goes into the project knowledge.
  const profile = input.context.find(d => d.title.toLowerCase().includes("kundenprofil"));
  if (profile) {
    assert.ok(profile.content.includes("Anna Huber"));
    assert.ok(!profile.content.includes('"task":'));
  }
  assert.equal(rule.source, "Gmail");
  assert.ok(input.context.every(d => typeof d.source === "string" && d.source.length > 0));
});

test("Fenced example data never creates open requirements or rules", () => {
  const p = project();
  p.brain.push({
    id: "sample", path: "sample.md", title: "Payload", kind: "context",
    content: ['```json', '{"example":"Ab 42 Gästen muss ein Bonus gewährt werden."}', '```'].join("\n"),
  });
  assert.ok(!compileWiki(p).some(d => d.derived && d.doc.title.includes("Bonus")));
  // The same sentence outside a code block is detected, so the check above is not vacuous.
  p.brain.push({ id: "plain", path: "plain.md", title: "Hinweis", kind: "context", content: "Ab 42 Gästen muss ein Bonus gewährt werden." });
  assert.ok(compileWiki(p).some(d => d.derived && d.doc.title.includes("Bonus")));
});
