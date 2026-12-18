// Ontology of the Second Brain, Obsidian style:
// - every note may start with YAML frontmatter: `typ: regel`, `tags: [buchung]`, and relations like `betrifft: [[Widget]]`
// - [[Wikilinks]] in the text connect notes (relation "verlinkt")
// From this we derive types, typed relations, backlinks and the graph.
import { parse } from "yaml";
import type { BrainDoc, Project, Role, Source, Ticket } from "../../lib/types";
import { EN } from "../../i18n";
import { getLang, translateTo, type Lang } from "../../lib/i18n";
import { deriveNotes } from "./analyze";
import { CONNECTORS } from "../../lib/roles";

/** Relation names come from frontmatter keys too, so unknown ones stay as written instead of counting as missing. */
export function relLabel(rel: string, lang: Lang = getLang()): string {
  const de = rel.replaceAll("_", " ");
  return lang === "en" ? EN[de] ?? EN[rel] ?? de : de;
}

/** Display name of a source; connector and note sources are named by the app, uploads keep their file name. */
export function sourceName(s: Source, lang: Lang = getLang()): string {
  if (s.connector) return translateTo(lang, CONNECTORS[s.connector].label);
  return s.kind === "text" ? translateTo(lang, "Notizen") : s.name;
}

export type NoteType =
  | "kunde"
  | "person"
  | "projekt"
  | "anforderung"
  | "regel"
  | "feature"
  | "entscheidung"
  | "angebot"
  | "meeting"
  | "ticket"
  | "quelle"
  | "notiz";

export const NOTE_TYPES: Record<NoteType, { label: string; desc: string }> = {
  kunde: { label: "Kunde", desc: "Auftraggeber des Projekts" },
  person: { label: "Person", desc: "Ansprechpartner und Beteiligte" },
  projekt: { label: "Projekt", desc: "Ziel und Umfang des Projekts" },
  anforderung: { label: "Anforderung", desc: "Was der Kunde braucht" },
  regel: { label: "Regel", desc: "Fachregel, die der Code einhalten muss" },
  feature: { label: "Feature", desc: "Baustein des Produkts" },
  entscheidung: { label: "Entscheidung", desc: "Beschluss oder Antwort auf eine Rückfrage" },
  angebot: { label: "Angebot", desc: "Umfang und Kosten" },
  meeting: { label: "Meeting", desc: "Gesprächsnotizen" },
  ticket: { label: "Ticket", desc: "Aufgabe auf dem Board" },
  quelle: { label: "Quelle", desc: "Herkunft eines Wiki-Eintrags" },
  notiz: { label: "Notiz", desc: "Ohne Typ" },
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
  /** generated entity page (client, person, project, detected rule …): a target for mentions like a curated note */
  derived?: boolean;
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
  // A ticket with the same title as a note must not make the note's links ambiguous.
  const notes = matches.length > 1 ? matches.filter(d => d.type !== "ticket") : matches;
  return notes.length === 1 ? notes[0] : undefined;
}

export function resolve(docs: ParsedDoc[], r: Relation) {
  return r.targetId ? docs.find(d => d.doc.id === r.targetId) : findByTitle(docs, r.target);
}

export type Knowledge = Pick<Project, "brain" | "sources" | "description" | "client" | "customer" | "tickets"> & { name?: string };

// Compile a fresh wiki from inputs. Never write inferred claims back into the sources.
// The structure (ids, relations, derived titles) is the same in both languages; only generated labels differ.
export function compileWiki(p: Knowledge, lang: Lang = getLang()): ParsedDoc[] {
  const translate = (de: string, vars?: Record<string, string | number>) => translateTo(lang, de, vars);
  const docs = p.brain.map(parseDoc);
  // The project page is named after the project, unless a curated note already uses that name.
  const named = !!p.name?.trim() && !findByTitle(docs, p.name);
  const project = parseDoc({ id: "project", title: named ? p.name!.trim() : translate("Projektbriefing"), content: [p.client, p.description].filter(Boolean).join("\n\n") });
  project.generated = true;
  project.derived = named;
  if (named) project.type = "projekt";
  docs.push(project);
  docs.push(...deriveNotes({ client: p.client, lang, docs, project, tickets: p.tickets, senders: p.customer.map(m => m.from) }));
  for (const m of p.customer) {
    const page = parseDoc({ id: "mail-" + m.id, title: translate("Nachricht von {name}", { name: m.from }), content: m.text });
    const sender = findByTitle(docs, m.from);
    if (sender) page.relations.push({ rel: "von", target: m.from, targetId: sender.doc.id });
    docs.push({ ...page, type: "quelle", generated: true });
  }
  const sources = new Map<string, ParsedDoc>();
  for (const s of p.sources) {
    if (!p.brain.some(d => d.sourceId === s.id)) continue;
    const page = parseDoc({ id: "source-" + s.id, title: translate("Quelle: {name}", { name: sourceName(s, lang) }), content: translate(s.kind === "mcp" ? "MCP-Beispieldaten" : s.kind === "text" ? "Eingaben aus dem Team" : "Hochgeladene Datei") });
    page.generated = true;
    page.type = "quelle";
    page.source = s;
    sources.set(s.id, page);
  }
  for (const d of docs) {
    const ticket = p.tickets.find(t => t.id === d.doc.ticketId);
    const ticketPage = ticket && docs.find(page => page.doc.id === "ticket-" + ticket.id);
    if (ticketPage && !d.relations.some(r => r.targetId === ticketPage.doc.id)) {
      d.relations.push({ rel: "betrifft", target: ticketPage.doc.title, targetId: ticketPage.doc.id });
    }
    const text = [d.body, ticket?.title, ticket?.description].join(" ").toLowerCase();
    for (const other of docs) {
      if (other === d || (other.generated && !other.derived) || other.doc.decision) continue;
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
  // Ticket pages mirror the board; the agent already has its ticket.
  return docs.filter(d => d.type !== "ticket").sort((a, b) => score(b) - score(a));
}

export const wikiFilename = (d: ParsedDoc) => "page-" + encodeURIComponent(d.doc.id) + ".md";
