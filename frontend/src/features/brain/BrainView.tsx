import { AgentAvatar } from "../../components/AgentAvatar";
import { PageIcon, SourceMark } from "./PageIcon";
import { lazy, Suspense, useMemo, useState, type ChangeEvent } from "react";
import { BrandIcon } from "../../components/BrandIcon";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { mockConnector } from "../../demo/mockConnector";
import { CONNECTORS } from "../../lib/roles";
import { logEntry } from "../../lib/store";
import { uid } from "../../lib/plan";
import type { BrainDoc, ConnectorId, Source } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "./markdown";
import { backlinks, compileWiki, resolve, findByTitle, NOTE_TYPES, parseDoc, type NoteType } from "./ontology";
import { OntologyView } from "./OntologyView";
import "./brain.css";

const GraphView = lazy(() => import("./GraphView"));

type AddMode = "mcp" | "text" | null;
type Mode = "doc" | "graph" | "onto";

const MODES: { id: Mode; label: string; icon: IconName }[] = [
  { id: "graph", label: "Graph", icon: "account_tree" },
  { id: "doc", label: "Dokument", icon: "book" },
  { id: "onto", label: "Wiki", icon: "category" },
];

export function BrainView({ project, update, me }: TabProps) {
  const [selection, setSelectedId] = useState<string>();
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showSources, setShowSources] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<NoteType>("notiz");
  const [mode, setMode] = useState<Mode>("graph");

  const parsed = useMemo(() => compileWiki(project), [project.brain, project.sources, project.customer, project.description, project.client, project.tickets]);
  const selectedId = selection ?? parsed.find(d => d.type === "regel")?.doc.id ?? parsed[0].doc.id;
  const source = project.sources.find(s => s.id === sourceFilter);

  const q = query.trim().toLowerCase();
  const docs = parsed.filter(
    ({ doc: d }) =>
      (!sourceFilter || d.sourceId === sourceFilter) &&
      (!q || d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q)),
  );
  const decisions = docs.filter(({ doc }) => doc.decision);
  const knowledge = docs.filter(({ doc }) => !doc.decision);
  const selectedParsed = parsed.find((d) => d.doc.id === selectedId);
  const selected = selectedParsed?.doc;
  const linkHandler = {
    exists: (title: string) => !!findByTitle(parsed, title),
    open: (title: string) => {
      const hit = findByTitle(parsed, title);
      if (hit) select(hit.doc.id);
      else createNote(title);
    },
  };
  const unusedConnectors = (Object.keys(CONNECTORS) as ConnectorId[]).filter(
    (c) => !project.sources.some((s) => s.connector === c),
  );

  function addDoc(source: Source, doc: Omit<BrainDoc, "id" | "sourceId">, isNewSource: boolean) {
    const newDoc: BrainDoc = { ...doc, id: uid(), sourceId: source.id };
    update((p) => ({
      ...p,
      sources: isNewSource
        ? [...p.sources, { ...source, docs: 1 }]
        : p.sources.map((s) => (s.id === source.id ? { ...s, docs: s.docs + 1 } : s)),
      brain: [...p.brain, newDoc],
      log: [...p.log, logEntry(me, "Wiki hinzugefügt · " + newDoc.title, "agent")],
    }));
    setSelectedId(newDoc.id);
    setSourceFilter(null);
    setQuery("");
    setShowSources(false);
    setMode("doc");
    setEditing(false);
    setAddMode(null);
  }

  function connect(c: ConnectorId) {
    const { source, doc } = mockConnector(c);
    addDoc(source, doc, true);
  }

  function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const source: Source = { id: uid(), kind: "upload", name: file.name, docs: 0 };
      const content = String(reader.result ?? "");
      const title = /^# (.+)$/m.exec(content)?.[1]?.trim() ?? file.name.replace(/\.[^.]+$/, "");
      addDoc(source, { title, path: file.name, content }, true);
    };
    reader.readAsText(file);
  }

  function saveNote() {
    if (!noteTitle.trim() || !noteText.trim()) return;
    const existing = project.sources.find((s) => s.kind === "text");
    const source: Source = existing ?? { id: uid(), kind: "text", name: "Notizen", docs: 0 };
    addDoc(source, { title: noteTitle.trim(), content: `---\ntype: ${noteType}\n---\n${noteText}` }, !existing);
    setNoteTitle("");
    setNoteText("");
  }

  /** Clicking a link to a note that does not exist yet creates it, like in Obsidian. */
  function createNote(title: string) {
    const existing = project.sources.find((s) => s.kind === "text");
    const source: Source = existing ?? { id: uid(), kind: "text", name: "Notizen", docs: 0 };
    const content = `---\ntype: notiz\n---\n# ${title}\n\n`;
    addDoc(source, { title, content }, !existing);
    setEditText(content);
    setEditing(true);
  }

  function startEdit() {
    if (!selected) return;
    setEditText(selected.content);
    setEditing(true);
  }

  function saveEdit() {
    if (!selected || selectedParsed?.generated || selected.decision) return;
    update((p) => ({
      ...p,
      log: [...p.log, logEntry(me, "Wiki bearbeitet · " + selected.title, "agent")],
      brain: p.brain.map(d => d.id === selected.id ? { ...d, original: d.original ?? d.content, content: editText } : d),
    }));
    setEditing(false);
  }

  function select(id: string) {
    setSelectedId(id);
    setEditing(false);
    setMode("doc");
  }

  const docItem = (page: ReturnType<typeof parseDoc>) => {
    const d = page.doc;
    const src = project.sources.find((s) => s.id === d.sourceId);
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
              {src && <SourceMark source={src} size={13} />}
              <span>{src?.name ?? NOTE_TYPES[page.type].label}</span>
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="brain">
      <aside className="brain__sources">
        <div className="brain__head">
          <h3>Projektwissen</h3>
          <span className="badge" aria-live="polite">{docs.length} von {parsed.length}</span>
        </div>
        <input type="search" className="brain__search" aria-label="Projektwissen durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Titel und Inhalte durchsuchen" />
        <button className="brain__source brain__filter" aria-expanded={showSources} onClick={() => setShowSources(!showSources)}>
          {source ? <SourceMark source={source} /> : <Icon name="cognition" size={18} />}
          <span className="brain__source-name">{source?.name ?? "Alle Quellen"}</span>
          {!source && project.sources.slice(0, 4).map(s => <SourceMark source={s} key={s.id} />)}
          <span aria-hidden="true">{showSources ? "▴" : "▾"}</span>
        </button>
        {showSources && (
          <ul className="brain__list">
            <li>
              <button className={`brain__source${sourceFilter === null ? " brain__source--active" : ""}`} onClick={() => { setSourceFilter(null); setShowSources(false); }}>
                <Icon name="cognition" size={16} />
                <span className="brain__source-name">Alle Quellen</span>
                <span className="badge">{parsed.length}</span>
              </button>
            </li>
            {project.sources.map((s) => (
              <li key={s.id}>
                <button
                  className={`brain__source${sourceFilter === s.id ? " brain__source--active" : ""}`}
                  onClick={() => { setSourceFilter(s.id); setShowSources(false); }}
                >
                  <SourceMark source={s} />
                  <span className="brain__source-name">{s.name}</span>
                  <span className="badge">{project.brain.filter(d => d.sourceId === s.id).length}</span>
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
              <input type="file" accept=".md,.txt,.csv,.json,text/*" hidden onChange={upload} />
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
                <button key={c} className="brain__connector" onClick={() => connect(c)}>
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
              <button className="btn btn--primary btn--sm" disabled={!noteTitle.trim() || !noteText.trim()} onClick={saveNote}>
                Notiz speichern
              </button>
            </div>
          )}
        </div>
        {(q || sourceFilter) && (
          <button className="btn btn--ghost btn--sm" onClick={() => { setQuery(""); setSourceFilter(null); }}>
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
            <GraphView docs={parsed} selectedId={selectedId} onOpen={select} onCreate={createNote} />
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
              </div>
              {selectedParsed.generated || selected.decision ? null : editing ? (
                <div className="row">
                  <button className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>
                    Abbrechen
                  </button>
                  <button className="btn btn--primary btn--sm" onClick={saveEdit}>
                    Speichern
                  </button>
                </div>
              ) : (
                <button className="btn btn--sm" onClick={startEdit}>
                  <Icon name="ink_pen" size={14} /> Bearbeiten
                </button>
              )}
            </header>
            {editing ? (
              <textarea className="brain__editor" value={editText} onChange={(e) => setEditText(e.target.value)} />
            ) : (
              <>
                <Properties doc={selectedParsed} docs={parsed} onOpen={select} links={linkHandler} />
                {selected.original !== undefined && (
                  <details>
                    <summary>Original anzeigen</summary>
                    <pre className="brain__raw">{selected.original}</pre>
                  </details>
                )}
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
                  {hit?.source && <SourceMark source={hit.source} size={14} />}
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
