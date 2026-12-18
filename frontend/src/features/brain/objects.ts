import { getLang, translateTo, type Lang } from "../../lib/i18n";
import { buildGraph, NOTE_TYPES, type GraphEdge, type NoteType, type ParsedDoc } from "./ontology";

export interface ObjectNode {
  id: string;
  title: string;
  detail: string;
  page?: ParsedDoc;
  kind: "page" | "value" | "tag" | "missing";
}

export interface Options {
  tags: boolean;
  missing: boolean;
  mentions: boolean;
  hidden: Set<NoteType>;
}

function plain(text: string) {
  return text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, title, alias) => alias || title)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "").trim();
}

function objectFor(page: ParsedDoc, lang: Lang): ObjectNode {
  const translate = (de: string) => translateTo(lang, de);
  const { doc, metadata, body } = page;
  const answer = doc.decision && /^\*\*(?:Antwort|Answer):\*\*\s*(.+)$/m.exec(body)?.[1];
  const message = doc.id.startsWith("mail-") && plain(body).match(/^[^?]+\?/)?.[0];
  const summary = typeof metadata.description === "string" ? metadata.description : "";
  const detail = summary || page.props.find(([k]) => ["rolle", "datum", "frist"].includes(k))?.[1]
    || /^\*\*Summe:\*\*\s*(.+)$/m.exec(body)?.[1] || translate(NOTE_TYPES[page.type].label);
  return {
    id: doc.id, page, kind: "page",
    title: answer || message || doc.title,
    detail: answer ? translate("Bestätigte Antwort") : message ? translate("Kundenanfrage") : plain(detail),
  };
}

// A two-column rule table expresses conditions and outcomes, one directed edge per row.
function ruleCases(page: ParsedDoc) {
  const table = page.body.match(/^(?:[ \t]*\|.*\|[ \t]*(?:\n|$))+/m)?.[0];
  if (!table) return [];
  const rows = table.trim().split("\n")
    .map(line => line.trim().slice(1, -1).split("|").map(plain));
  if (rows.length < 3 || rows.some(row => row.length !== 2) || !rows[1].every(c => /^:?-{3,}:?$/.test(c))) return [];
  const [condition, outcome] = rows[0];
  return rows.slice(2).filter(([a, b]) => a && b).map(([a, b]) => ({
    label: /^\d|^ab \d/i.test(a) ? a + " " + condition : condition + ": " + a,
    title: b, detail: outcome,
  }));
}

// Orient equivalent predicates in one direction so that a reciprocal link is drawn only once.
const inverse = new Map([
  ["quelle", "dokumentiert"], ["erfüllt", "umgesetzt durch"], ["gilt_für", "wendet an"], ["teilnehmende", "nimmt teil an"], ["ansprechperson", "Ansprechperson für"],
  ["von", "schreibt"],
]);
const predicates = new Map([
  ["kunde", "für"], ["arbeitet_bei", "arbeitet bei"], ["tag", "Schlagwort"],
]);

export function objectGraph(docs: ParsedDoc[], options: Options, lang: Lang = getLang()) {
  const translate = (de: string) => translateTo(lang, de);
  const graph = buildGraph(docs, options.tags);
  const hasInput = docs.some(d => !d.generated);
  const pages = docs.filter(d => (!d.source || options.mentions) && !options.hidden.has(d.type) &&
    (d.doc.id !== "project" || d.derived || options.mentions || !hasInput));
  const nodes = new Map<string, ObjectNode>(pages.map(p => [p.doc.id, objectFor(p, lang)]));
  const edges: GraphEdge[] = [];
  const insert = (source: string, target: string, rel: string) => {
    if (!edges.some(e => e.source === source && e.target === target && e.rel === rel)) edges.push({ source, target, rel });
  };
  const reached = (id: string) => edges.some(e => e.source === id || e.target === id);
  for (const page of pages) {
    if (page.type !== "regel") continue;
    for (const row of ruleCases(page)) {
      const id = page.doc.id + ":value:" + row.title;
      nodes.set(id, { id, title: row.title, detail: row.detail, kind: "value", page });
      insert(page.doc.id, id, row.label);
    }
  }
  for (const node of graph.nodes) {
    if (node.kind === "doc" || (node.kind === "missing" && !options.missing)) continue;
    nodes.set(node.id, { id: node.id, title: node.label, detail: translate(node.kind === "tag" ? "Schlagwort" : "Offener Link"), kind: node.kind });
  }
  const references = [];
  for (const { source, target, rel } of graph.edges) {
    if (!nodes.has(source) || !nodes.has(target)) continue;
    if (rel === "erwähnt" || rel === "verlinkt") {
      references.push({ source, target, rel });
      continue;
    }
    const reverse = rel === "kunde" && nodes.get(source)?.page?.type === "angebot" ? "erhält" : inverse.get(rel);
    if (!options.mentions && rel === "arbeitet_bei" && graph.edges.some(e => e.source === target && e.target === source && e.rel === "ansprechperson")) continue;
    if (reverse) insert(target, source, reverse);
    else insert(source, target, predicates.get(rel) ?? rel.replaceAll("_", " "));
  }
  for (const { source, target, rel } of references) {
    if (options.mentions || nodes.get(source)?.page?.doc.decision || !reached(source) || !reached(target)) {
      insert(source, target, rel);
    }
  }
  for (const n of nodes.values()) {
    if (!reached(n.id) && !n.page) nodes.delete(n.id);
  }
  return { nodes: [...nodes.values()], edges };
}
