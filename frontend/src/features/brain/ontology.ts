// Ontology of the Second Brain, Obsidian style:
// - every note may start with YAML frontmatter: `typ: regel`, `tags: [buchung]`, and relations like `betrifft: [[Widget]]`
// - [[Wikilinks]] in the text connect notes (relation "verlinkt")
// From this we derive types, typed relations, backlinks and the graph.
import { parse } from "yaml";
import type { BrainDoc, Project, Role, Source, Ticket } from "../../lib/types";

export type NoteType =
  | "kunde"
  | "person"
  | "anforderung"
  | "regel"
  | "feature"
  | "entscheidung"
  | "angebot"
  | "meeting"
  | "quelle"
  | "notiz";

export const NOTE_TYPES: Record<NoteType, { label: string; color: string; desc: string }> = {
  kunde: { label: "Kunde", color: "#121a38", desc: "Auftraggeber des Projekts" },
  person: { label: "Person", color: "#8e4ec6", desc: "Ansprechpartner und Beteiligte" },
  anforderung: { label: "Anforderung", color: "#0090ff", desc: "Was der Kunde braucht" },
  regel: { label: "Regel", color: "#e5484d", desc: "Fachregel, die der Code einhalten muss" },
  feature: { label: "Feature", color: "#12a594", desc: "Baustein des Produkts" },
  entscheidung: { label: "Entscheidung", color: "#30a46c", desc: "Beschluss oder Antwort auf eine Rückfrage" },
  angebot: { label: "Angebot", color: "#f5a524", desc: "Umfang und Kosten" },
  meeting: { label: "Meeting", color: "#d6409f", desc: "Gesprächsnotizen" },
  quelle: { label: "Quelle", color: "#8b8d98", desc: "Herkunft eines Wiki-Eintrags" },
  notiz: { label: "Notiz", color: "#b5b5ae", desc: "Ohne Typ" },
};

export interface Relation {
  rel: string;
  target: string;
  targetId?: string;
}

export interface ParsedDoc {
  doc: BrainDoc;
  type: NoteType;
  tags: string[];
  /** frontmatter properties without links, shown like Obsidian's "Properties" */
  props: [string, string][];
  relations: Relation[];
  body: string;
  metadata: Record<string, unknown>;
  generated?: boolean;
  source?: Source;
}

const LINK = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;

function linksIn(text: string): string[] {
  return [...text.matchAll(LINK)].map((m) => m[1]!.trim());
}

function metadataOf(raw: string): Record<string, unknown> {
  // Legacy Ensemble files used unquoted, comma-separated wikilinks.
  const yaml = raw.replace(/^([^:\n]+):\s*(\[\[.*\]\])$/gm, (_, k, v) => k + ": " + JSON.stringify(v));
  try {
    const value = parse(yaml, { maxAliasCount: 20, logLevel: "silent" });
    if (value && typeof value === "object" && !Array.isArray(value)) {
      JSON.stringify(value); // Reject cyclic YAML aliases before rendering properties.
      return value;
    }
  } catch {
    // Preserve unparseable input as text.
  }
  return {};
}

export function parseDoc(doc: BrainDoc): ParsedDoc {
  const text = doc.content.replace(/\r/g, "");
  const fm = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  const metadata = fm ? metadataOf(fm[1]) : {};
  const body = fm && Object.keys(metadata).length ? text.slice(fm[0].length) : text;
  const kind = typeof metadata.type === "string" ? metadata.type : typeof metadata.typ === "string" ? metadata.typ : "notiz";
  const type = doc.decision ? "entscheidung" : Object.hasOwn(NOTE_TYPES, kind) ? kind as NoteType : "notiz";
  const tags = [metadata.tags ?? []].flat().filter((t): t is string => typeof t === "string");
  const props: [string, string][] = [];
  const relations: Relation[] = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (["type", "typ", "tags", "title"].includes(key)) continue;
    const label = typeof value === "object" ? JSON.stringify(value) : String(value);
    const targets = linksIn(label);
    if (targets.length) targets.forEach(target => relations.push({ rel: key, target }));
    else props.push([key, label]);
  }
  const paths = [...body.matchAll(/\]\(([^():#]+\.md)(?:#[^)]*)?\)/gi)].map(m => m[1]);
  for (const target of [...linksIn(body), ...paths]) {
    if (!relations.some(r => r.target === target)) relations.push({ rel: "verlinkt", target });
  }
  if (doc.path && typeof metadata.title === "string" && metadata.title.trim()) {
    doc = { ...doc, title: metadata.title.trim() };
  }
  return { doc, type, tags, props, relations, body, metadata };
}

export function findByTitle(docs: ParsedDoc[], title: string): ParsedDoc | undefined {
  const t = title.trim().toLowerCase().replace(/^\.?\//, "");
  const matches = docs.filter(d => d.doc.title.toLowerCase() === t || d.doc.path?.toLowerCase() === t);
  return matches.length === 1 ? matches[0] : undefined;
}

export function resolve(docs: ParsedDoc[], r: Relation) {
  return r.targetId ? docs.find(d => d.doc.id === r.targetId) : findByTitle(docs, r.target);
}

export type Knowledge = Pick<Project, "brain" | "sources" | "description" | "client" | "customer" | "tickets">;

// Compile a fresh wiki from inputs. Never write inferred claims back into the sources.
export function compileWiki(p: Knowledge): ParsedDoc[] {
  const docs = p.brain.map(parseDoc);
  const project = parseDoc({ id: "project", title: "Projektbriefing", content: [p.client, p.description].filter(Boolean).join("\n\n") });
  project.generated = true;
  docs.push(project);
  for (const m of p.customer) {
    const page = parseDoc({ id: "mail-" + m.id, title: "Nachricht von " + m.from, content: m.text });
    const sender = findByTitle(docs, m.from);
    if (sender) page.relations.push({ rel: "von", target: m.from, targetId: sender.doc.id });
    docs.push({ ...page, type: "quelle", generated: true });
  }
  const sources = new Map<string, ParsedDoc>();
  for (const s of p.sources) {
    if (!p.brain.some(d => d.sourceId === s.id)) continue;
    const page = parseDoc({ id: "source-" + s.id, title: "Quelle · " + s.name, content: s.kind === "mcp" ? "MCP · Beispieldaten" : s.kind === "text" ? "Eingaben aus dem Team" : "Hochgeladene Datei" });
    page.generated = true;
    page.type = "quelle";
    page.source = s;
    sources.set(s.id, page);
  }
  for (const d of docs) {
    const ticket = p.tickets.find(t => t.id === d.doc.ticketId);
    const text = [d.body, ticket?.title, ticket?.description].join(" ").toLowerCase();
    for (const other of docs) {
      if (other === d || other.generated || other.doc.decision) continue;
      const title = other.doc.title.toLowerCase();
      if (title.length < 4 || !text.includes(title) || findByTitle(docs, title) !== other) continue;
      const pattern = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!new RegExp("(?<![\\p{L}\\p{N}])" + pattern + "(?![\\p{L}\\p{N}])", "u").test(text)) continue;
      if (!d.relations.some(r => resolve(docs, r) === other)) {
        d.relations.push({ rel: "erwähnt", target: other.doc.title, targetId: other.doc.id });
      }
    }
    const source = sources.get(d.doc.sourceId ?? "");
    if (source) d.relations.push({ rel: "stammt aus", target: source.doc.title, targetId: source.doc.id });
    if (d !== project && !d.relations.length) {
      d.relations.push({ rel: "gehört zu", target: project.doc.title, targetId: project.doc.id });
    }
  }
  for (const page of sources.values()) {
    page.relations.push({ rel: "gehört zu", target: project.doc.title, targetId: project.doc.id });
  }
  return [...docs, ...sources.values()];
}

export interface Backlink {
  from: ParsedDoc;
  rel: string;
}

export function backlinks(docs: ParsedDoc[], target: ParsedDoc): Backlink[] {
  return docs.flatMap(d => d.relations.filter(r => resolve(docs, r) === target).map(r => ({ from: d, rel: r.rel })));
}

// ---------- Graph ----------

export interface GraphNode {
  id: string;
  label: string;
  kind: "doc" | "missing" | "tag";
  type?: NoteType;
  docId?: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  rel: string;
}

export function buildGraph(docs: ParsedDoc[], withTags: boolean): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  for (const d of docs) nodes.set(d.doc.id, { id: d.doc.id, label: d.doc.title, kind: "doc", type: d.type, docId: d.doc.id });

  for (const d of docs) {
    for (const r of d.relations) {
      const hit = resolve(docs, r);
      let id = hit?.doc.id;
      if (!id) {
        // Unresolved link: Obsidian shows it as a ghost node.
        id = `missing:${r.target.toLowerCase()}`;
        if (!nodes.has(id)) nodes.set(id, { id, label: r.target, kind: "missing" });
      }
      if (id !== d.doc.id) edges.push({ source: d.doc.id, target: id, rel: r.rel });
    }
    if (withTags) {
      for (const tag of d.tags) {
        const id = `tag:${tag}`;
        if (!nodes.has(id)) nodes.set(id, { id, label: `#${tag}`, kind: "tag" });
        edges.push({ source: d.doc.id, target: id, rel: "tag" });
      }
    }
  }
  return { nodes: [...nodes.values()], edges };
}

const readingOrder: Record<Role, NoteType[]> = {
  pm: ["anforderung", "angebot", "meeting", "kunde"],
  frontend: ["feature", "regel", "anforderung"],
  backend: ["regel", "feature", "anforderung"],
  qa: ["regel", "anforderung", "feature"],
};

/** Every role sees the same pages. Task and role only change reading order. */
export function agentContext(docs: ParsedDoc[], role: Role, ticket: Ticket) {
  const task = (ticket.title + " " + ticket.description).toLowerCase();
  const score = (page: ParsedDoc) => {
    if (page.doc.ticketId === ticket.id) return 100;
    if (page.doc.decision) return 90;
    if (task.includes(page.doc.title.toLowerCase())) return 80;
    const rank = readingOrder[role].indexOf(page.type);
    return rank >= 0 ? 10 - rank : page.generated ? 0 : 1;
  };
  return [...docs].sort((a, b) => score(b) - score(a));
}

export const wikiFilename = (d: ParsedDoc) => "page-" + encodeURIComponent(d.doc.id) + ".md";
