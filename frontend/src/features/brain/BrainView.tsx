import { AgentAvatar } from "../../components/AgentAvatar";
import { PageIcon } from "./PageIcon";
import { lazy, Suspense, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { BrandIcon } from "../../components/BrandIcon";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { mockConnector, sourceLabel } from "../../demo/mockConnector";
import { useBuild } from "../../lib/build";
import { CONNECTORS } from "../../lib/roles";
import type { BrainDoc, ConnectorId } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "./markdown";
import { backlinks, compileWiki, resolve, findByTitle, NOTE_TYPES, parseDoc, type NoteType } from "./ontology";
import { OntologyView } from "./OntologyView";
import "./brain.css";

const GraphView = lazy(() => import("./GraphView"));

type AddMode = "mcp" | "text" | null;
type Mode = "doc" | "graph" | "onto";
type Kind = "context" | "agent" | "decision";

const MODES: { id: Mode; label: string; icon: IconName }[] = [
  { id: "graph", label: "Graph", icon: "account_tree" },
  { id: "doc", label: "Dokument", icon: "book" },
  { id: "onto", label: "Wiki", icon: "category" },
];

const KIND_LABEL: Record<Kind, string> = { context: "Kontext", agent: "Agent", decision: "Beschluss" };
const KINDS = Object.keys(KIND_LABEL) as Kind[];

export function BrainView({ project }: TabProps) {
  const { brain, busy, uploading, actionError, saveBrainDoc, deleteBrainDoc, upload: uploadFile } = useBuild();
  const [selection, setSelectedId] = useState<string>();
  const [kindFilter, setKindFilter] = useState<Kind | null>(null);
  const [query, setQuery] = useState("");
  const [showKinds, setShowKinds] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<NoteType>("notiz");
  const [mode, setMode] = useState<Mode>("graph");
  // Title of a document just sent to the server: opened as soon as it shows up in the knowledge base.
  const [pendingTitle, setPendingTitle] = useState<string | null>(null);

  // The server's documents are the only source; the id is the server path.
  const kinds = useMemo(() => new Map<string, Kind>(brain.map((f) => [f.path, f.kind])), [brain]);
  const docs0: BrainDoc[] = useMemo(
    () => brain.map((f) => ({ id: f.path, path: f.path, title: f.title, content: f.content, decision: f.kind === "decision", source: f.source })),
    [brain],
  );
  // project.tickets is a new array on every stream message; recompile (and re-layout the graph) only
  // when a ticket the wiki can refer to really changed.
  const ticketsKey = project.tickets.map((t) => `${t.id}\u0000${t.status}\u0000${t.title}\u0000${t.description}`).join("\u0001");
  const tickets = useMemo(() => project.tickets, [ticketsKey]); // keyed on content on purpose
  const parsed = useMemo(
    () => compileWiki({ brain: docs0, customer: project.customer, description: project.description, client: project.client, tickets }),
    [docs0, project.customer, project.description, project.client, tickets],
  );
  const kindOf = (id: string): Kind | undefined => kinds.get(id);
  const selectedId = selection ?? parsed.find((d) => d.type === "regel")?.doc.id ?? parsed[0]?.doc.id;

  useEffect(() => {
    if (!pendingTitle) return;
    const hit = docs0.find((d) => d.title === pendingTitle);
    if (hit) {
      setPendingTitle(null);
      setSelectedId(hit.id);
    }
  }, [pendingTitle, docs0]);

  const q = query.trim().toLowerCase();
  const docs = parsed.filter(
    ({ doc: d }) =>
      (!kindFilter || kindOf(d.id) === kindFilter) &&
      (!q || d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q)),
  );
  const decisions = docs.filter(({ doc }) => doc.decision);
  const knowledge = docs.filter(({ doc }) => !doc.decision);
  const selectedParsed = parsed.find((d) => d.doc.id === selectedId);
  const selected = selectedParsed?.doc;
  const selectedKind = selected ? kindOf(selected.id) : undefined;
  const linkHandler = {
    exists: (title: string) => !!findByTitle(parsed, title),
    open: (title: string) => {
      const hit = findByTitle(parsed, title);
      if (hit) select(hit.doc.id);
      else createNote(title);
    },
  };
  const unusedConnectors = (Object.keys(CONNECTORS) as ConnectorId[]).filter(
    (c) => !docs0.some((d) => d.title === mockConnector(c).doc.title),
  );

  /** False when the server refused; the reason is shown through actionError and the input stays. */
  const save = (input: { path?: string; title: string; content: string; source?: string }) => saveBrainDoc(input);

  async function connect(c: ConnectorId) {
    const { doc, source } = mockConnector(c);
    if (await save({ title: doc.title, content: doc.content, source: sourceLabel(source) })) {
      setPendingTitle(doc.title);
      setMode("doc");
      setAddMode(null);
    }
  }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    // Stop at the first refused file, so its error stays visible and nothing after it is sent.
    for (const file of files) {
      if (!(await uploadFile(file))) return;
    }
  }

  async function saveNote() {
    const title = noteTitle.trim();
    if (!title || !noteText.trim()) return;
    if (await save({ title, content: `---\ntype: ${noteType}\n---\n${noteText}` })) {
      setPendingTitle(title);
      setNoteTitle("");
      setNoteText("");
      setMode("doc");
      setEditing(false);
      setAddMode(null);
    }
  }

  /** Clicking a link to a note that does not exist yet creates it, like in Obsidian. */
  async function createNote(title: string) {
    const content = `---\ntype: notiz\n---\n# ${title}\n\n`;
    if (await save({ title, content })) {
      setPendingTitle(title);
      setMode("doc");
    }
  }

  function startEdit() {
    if (!selected) return;
    setEditText(selected.content);
    setEditing(true);
  }

  async function saveEdit() {
    if (!selected || selectedParsed?.generated || selected.decision) return;
    if (await save({ path: selected.id, title: selected.title, content: editText })) setEditing(false);
  }

  async function remove() {
    if (!selected || selectedParsed?.generated || !window.confirm(`„${selected.title}“ aus dem Projektwissen löschen?`)) return;
    if (await deleteBrainDoc(selected.id)) {
      setSelectedId(undefined);
      setEditing(false);
    }
  }

  function select(id: string) {
    setSelectedId(id);
    setEditing(false);
    setMode("doc");
  }

  const docItem = (page: ReturnType<typeof parseDoc>) => {
    const d = page.doc;
    const kind = kindOf(d.id);
    const source = d.source;
    return (
      <li key={d.id}>
        <button
          className={`brain__doc${d.id === selectedId ? " brain__doc--active" : ""}${d.decision ? " brain__doc--decision" : ""}`}
          onClick={() => select(d.id)}
        >
          <span className="brain__mark"><PageIcon page={page} /></span>
          <span className="brain__doc-text">
            <span className="brain__doc-title">{d.title}</span>
            <span className="brain__origin small muted">
              <span>{kind ? KIND_LABEL[kind] : NOTE_TYPES[page.type].label}</span>
              {source && <span>· {source}</span>}
            </span>
          </span>
        </button>
      </li>
    );
  };

  const readOnly = !selectedParsed || selectedParsed.generated || !selectedKind || selected?.decision;

  return (
    <div className="brain">
      <aside className="brain__sources">
        <div className="brain__head">
          <h3>Projektwissen</h3>
          <span className="badge" aria-live="polite">{docs.length} von {parsed.length}</span>
        </div>
        <p className="small muted">Dieses Wissen geht bei jedem Prompt an alle Agenten mit.</p>
        <input type="search" className="brain__search" aria-label="Projektwissen durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Titel und Inhalte durchsuchen" />
        <button className="brain__source brain__filter" aria-expanded={showKinds} onClick={() => setShowKinds(!showKinds)}>
          <Icon name="cognition" size={18} />
          <span className="brain__source-name">{kindFilter ? KIND_LABEL[kindFilter] : "Alle Arten"}</span>
          <span aria-hidden="true">{showKinds ? "▴" : "▾"}</span>
        </button>
        {showKinds && (
          <ul className="brain__list">
            <li>
              <button className={`brain__source${kindFilter === null ? " brain__source--active" : ""}`} onClick={() => { setKindFilter(null); setShowKinds(false); }}>
                <Icon name="cognition" size={16} />
                <span className="brain__source-name">Alle Arten</span>
                <span className="badge">{docs0.length}</span>
              </button>
            </li>
            {KINDS.map((k) => (
              <li key={k}>
                <button
                  className={`brain__source${kindFilter === k ? " brain__source--active" : ""}`}
                  onClick={() => { setKindFilter(k); setShowKinds(false); }}
                >
                  <span className="brain__source-name">{KIND_LABEL[k]}</span>
                  <span className="badge">{brain.filter((f) => f.kind === k).length}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="brain__add">
          <div className="brain__add-buttons">
            <button className={`btn btn--sm${addMode === "mcp" ? " btn--primary" : ""}`} onClick={() => setAddMode(addMode === "mcp" ? null : "mcp")}>
              <Icon name="join" size={14} /> MCP
            </button>
            <label className="btn btn--sm">
              <Icon name="arrow_upload_progress" size={14} /> Datei
              <input type="file" multiple accept=".md,.txt,.csv,.json,text/*" hidden disabled={uploading} onChange={(e) => void upload(e)} />
            </label>
            <button className={`btn btn--sm${addMode === "text" ? " btn--primary" : ""}`} onClick={() => setAddMode(addMode === "text" ? null : "text")}>
              <Icon name="ink_pen" size={14} /> Notiz
            </button>
          </div>

          {addMode === "mcp" && (
            <div className="brain__panel">
              <span className="small muted">MCP-Demo · Beispieldaten aus Bistro Wien</span>
              {unusedConnectors.length === 0 && <span className="small muted">Alle Konnektoren sind verbunden.</span>}
              {unusedConnectors.map((c) => (
                <button key={c} className="brain__connector" disabled={busy} onClick={() => void connect(c)}>
                  <BrandIcon id={c} size={16} />
                  <span>
                    <strong>{CONNECTORS[c].label}</strong>
                    <span className="small muted"> · {CONNECTORS[c].hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {addMode === "text" && (
            <div className="brain__panel">
              <label className="field small">
                Titel
                <input value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder="z. B. Meeting mit Frau Huber" />
              </label>
              <label className="field small">
                Typ
                <select value={noteType} onChange={(e) => setNoteType(e.target.value as NoteType)}>
                  {(Object.keys(NOTE_TYPES) as NoteType[]).map((t) => (
                    <option key={t} value={t}>
                      {NOTE_TYPES[t].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field small">
                Inhalt (Markdown, [[Links]] zu anderen Notizen)
                <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="# Notiz&#10;&#10;- Punkt eins" />
              </label>
              <button className="btn btn--primary btn--sm" disabled={busy || !noteTitle.trim() || !noteText.trim()} onClick={() => void saveNote()}>
                Notiz speichern
              </button>
            </div>
          )}
          {actionError && <p className="small" role="alert" style={{ color: "#b42318", fontWeight: 600 }}>{actionError}</p>}
        </div>
        {(q || kindFilter) && (
          <button className="btn btn--ghost btn--sm" onClick={() => { setQuery(""); setKindFilter(null); }}>
            Suche und Filter zurücksetzen
          </button>
        )}
        {decisions.length > 0 && (
          <>
            <h4 className="brain__group">Bestätigte Entscheidungen</h4>
            <ul className="brain__list">{decisions.map(docItem)}</ul>
          </>
        )}
        {knowledge.length > 0 && (
          <>
            <h4 className="brain__group">Dokumente</h4>
            <ul className="brain__list">{knowledge.map(docItem)}</ul>
          </>
        )}
        {docs.length === 0 && <p className="small muted">{parsed.length ? "Keine passenden Dokumente." : "Lade eine Datei hoch oder erstelle deine erste Notiz."}</p>}
      </aside>

      <main className="brain__main">
        <div className="brain__shared">
          <button className="brain__team" onClick={() => setMode("onto")}>
            <span className="brain__portraits">
              {project.agents.slice(0, 5).map(a => <AgentAvatar key={a.id} agent={a} size={30} />)}
            </span>
            Agentenkontext
          </button>
          <button className="btn btn--sm" onClick={() => void import("./wiki").then(m => m.downloadWiki(project, parsed))} title="Wiki, Originale und Projektprotokoll als ZIP herunterladen">
            OKF-Export
          </button>
          <div className="segmented brain__modes">
            {MODES.map((m) => (
              <button key={m.id} className={mode === m.id ? "is-on" : ""} onClick={() => setMode(m.id)}>
                <Icon name={m.icon} size={14} /> {m.label}
              </button>
            ))}
          </div>
        </div>

        {mode === "graph" && (
          <Suspense fallback={<p className="muted">Graph wird geladen …</p>}>
            <GraphView docs={parsed} selectedId={selectedId ?? ""} onOpen={select} onCreate={(t) => void createNote(t)} />
          </Suspense>
        )}
        {mode === "onto" && <OntologyView project={project} docs={parsed} onOpen={select} />}

        {mode !== "doc" ? null : selected && selectedParsed ? (
          <article className="card brain__doc-view">
            <header className="brain__doc-head">
              <div className="row">
                <PageIcon page={selectedParsed} size={24} />
                <h3>{selected.title}</h3>
                <span className="badge">{NOTE_TYPES[selectedParsed.type].label}</span>
                {selectedKind && <span className="badge">{KIND_LABEL[selectedKind]}</span>}
              </div>
              {readOnly ? null : editing ? (
                <div className="row">
                  <button className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>
                    Abbrechen
                  </button>
                  <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void saveEdit()}>
                    Speichern
                  </button>
                </div>
              ) : (
                <div className="row">
                  <button className="btn btn--sm" onClick={startEdit}>
                    <Icon name="ink_pen" size={14} /> Bearbeiten
                  </button>
                  <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void remove()}>
                    Löschen
                  </button>
                </div>
              )}
            </header>
            {editing ? (
              <textarea className="brain__editor" value={editText} onChange={(e) => setEditText(e.target.value)} />
            ) : (
              <>
                <Properties doc={selectedParsed} docs={parsed} onOpen={select} links={linkHandler} />
                <Markdown source={selectedParsed.body} onLink={linkHandler} />
                <Backlinks items={backlinks(parsed, selectedParsed)} onOpen={select} />
              </>
            )}
          </article>
        ) : (
          <div className="brain__empty muted">
            <Icon name="cognition" size={32} />
            <p>Wähle ein Dokument aus oder füge eine Quelle hinzu.</p>
          </div>
        )}
      </main>
    </div>
  );
}

function Properties({ doc, docs, onOpen, links }: { docs: ReturnType<typeof parseDoc>[]; onOpen: (id: string) => void; doc: ReturnType<typeof parseDoc>; links: { open: (t: string) => void; exists: (t: string) => boolean } }) {
  if (!doc.tags.length && !doc.props.length && !doc.relations.some((r) => r.rel !== "verlinkt")) return null;
  return (
    <dl className="props">
      {doc.tags.length > 0 && (
        <>
          <dt>Tags</dt>
          <dd>
            {doc.tags.map((t) => (
              <span key={t} className="props__tag">
                #{t}
              </span>
            ))}
          </dd>
        </>
      )}
      {doc.props.map(([k, v]) => (
        <div key={k} className="props__row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
      {doc.relations
        .filter((r) => r.rel !== "verlinkt")
        .map((r) => {
          const hit = resolve(docs, r);
          return (
            <div key={r.rel + (r.targetId ?? r.target)} className="props__row">
              <dt>{r.rel.replaceAll("_", " ")}</dt>
              <dd>
                <a
                  href="#"
                  className={`wikilink${hit ? "" : " wikilink--missing"}`}
                  onClick={(e) => {
                    e.preventDefault();
                    if (hit) onOpen(hit.doc.id);
                    else links.open(r.target);
                  }}
                >
                  {r.target}
                </a>
              </dd>
            </div>
          );
        })}
    </dl>
  );
}

function Backlinks({ items, onOpen }: { items: ReturnType<typeof backlinks>; onOpen: (id: string) => void }) {
  return (
    <section className="backlinks">
      <h4>Verbindungen von ({items.length})</h4>
      {items.length === 0 ? (
        <p className="small muted">Keine anderen Notizen verweisen hierher.</p>
      ) : (
        <ul>
          {items.map((b) => (
            <li key={b.from.doc.id + b.rel}>
              <button onClick={() => onOpen(b.from.doc.id)}>
                <PageIcon page={b.from} size={18} />
                {b.from.doc.title}
                <span className="small muted">{b.rel}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
