import { useState, type ChangeEvent } from "react";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { CONNECTORS, ROLES } from "../../lib/roles";
import { uid } from "../../lib/plan";
import type { BrainDoc, ConnectorId, Source } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "./markdown";
import "./brain.css";

type AddMode = "mcp" | "upload" | "text" | null;

function sourceIcon(s: Source): IconName {
  if (s.kind === "mcp" && s.connector) return CONNECTORS[s.connector].icon;
  return s.kind === "upload" ? "attach_file" : "ink_pen";
}

export function BrainView({ project, update, me }: TabProps) {
  const [selectedId, setSelectedId] = useState<string | undefined>(project.brain[0]?.id);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");

  const q = query.trim().toLowerCase();
  const docs = project.brain.filter(
    (d) =>
      (!sourceFilter || d.sourceId === sourceFilter) &&
      (!q || d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q)),
  );
  const decisions = docs.filter((d) => d.decision);
  const knowledge = docs.filter((d) => !d.decision);
  const selected = project.brain.find((d) => d.id === selectedId);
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
    }));
    setSelectedId(newDoc.id);
    setEditing(false);
    setAddMode(null);
  }

  function connect(c: ConnectorId) {
    const info = CONNECTORS[c];
    const source: Source = { id: uid(), kind: "mcp", connector: c, name: `${info.label} · verbunden`, docs: 0 };
    addDoc(
      source,
      {
        title: `${info.label}-Import`,
        content: `# ${info.label}-Import\n\nÜber MCP verbunden: ${info.hint}.\n\n- Quelle: **${info.label}**\n- Importiert von ${me}\n- Stand: ${new Date().toLocaleString("de-AT")}`,
      },
      true,
    );
  }

  function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const source: Source = { id: uid(), kind: "upload", name: file.name, docs: 0 };
      addDoc(source, { title: file.name.replace(/\.[^.]+$/, ""), content: String(reader.result ?? "") }, true);
    };
    reader.readAsText(file);
  }

  function saveNote() {
    if (!noteTitle.trim() || !noteText.trim()) return;
    const existing = project.sources.find((s) => s.kind === "text");
    const source: Source = existing ?? { id: uid(), kind: "text", name: "Notizen", docs: 0 };
    addDoc(source, { title: noteTitle.trim(), content: noteText }, !existing);
    setNoteTitle("");
    setNoteText("");
  }

  function startEdit() {
    if (!selected) return;
    setEditText(selected.content);
    setEditing(true);
  }

  function saveEdit() {
    if (!selected) return;
    update((p) => ({ ...p, brain: p.brain.map((d) => (d.id === selected.id ? { ...d, content: editText } : d)) }));
    setEditing(false);
  }

  function select(id: string) {
    setSelectedId(id);
    setEditing(false);
  }

  const docItem = (d: BrainDoc) => {
    const src = project.sources.find((s) => s.id === d.sourceId);
    return (
      <li key={d.id}>
        <button
          className={`brain__doc${d.id === selectedId ? " brain__doc--active" : ""}${d.decision ? " brain__doc--decision" : ""}`}
          onClick={() => select(d.id)}
        >
          <Icon name={d.decision ? "check_circle" : "book"} size={16} />
          <span className="brain__doc-text">
            <span className="brain__doc-title">{d.title}</span>
            <span className="small muted">{src ? src.name : "Projekt"}</span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="brain">
      <aside className="brain__sources">
        <div className="brain__head">
          <h3>Quellen</h3>
          <span className="small muted">{project.sources.reduce((n, s) => n + s.docs, 0)} Dokumente</span>
        </div>
        <ul className="brain__list">
          <li>
            <button className={`brain__source${sourceFilter === null ? " brain__source--active" : ""}`} onClick={() => setSourceFilter(null)}>
              <Icon name="cognition" size={16} />
              <span className="brain__source-name">Alle Quellen</span>
              <span className="badge">{project.brain.length}</span>
            </button>
          </li>
          {project.sources.map((s) => (
            <li key={s.id}>
              <button
                className={`brain__source${sourceFilter === s.id ? " brain__source--active" : ""}`}
                onClick={() => setSourceFilter(sourceFilter === s.id ? null : s.id)}
              >
                <Icon name={sourceIcon(s)} size={16} />
                <span className="brain__source-name">{s.name}</span>
                <span className="badge">{s.docs}</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="brain__add">
          <span className="small muted">+ Quelle</span>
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
              {unusedConnectors.length === 0 && <span className="small muted">Alle Konnektoren sind verbunden.</span>}
              {unusedConnectors.map((c) => (
                <button key={c} className="brain__connector" onClick={() => connect(c)}>
                  <Icon name={CONNECTORS[c].icon} size={16} />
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
                Inhalt (Markdown)
                <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="# Notiz&#10;&#10;- Punkt eins" />
              </label>
              <button className="btn btn--primary btn--sm" disabled={!noteTitle.trim() || !noteText.trim()} onClick={saveNote}>
                Notiz speichern
              </button>
            </div>
          )}
        </div>
      </aside>

      <section className="brain__docs">
        <input className="brain__search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Wissen durchsuchen …" />
        {decisions.length > 0 && (
          <>
            <h4 className="brain__group">Bestätigte Entscheidungen</h4>
            <ul className="brain__list">{decisions.map(docItem)}</ul>
          </>
        )}
        <h4 className="brain__group">Wissen</h4>
        {knowledge.length === 0 ? <p className="small muted">Keine Dokumente gefunden.</p> : <ul className="brain__list">{knowledge.map(docItem)}</ul>}
      </section>

      <main className="brain__main">
        <div className="brain__shared">
          <span className="brain__dots">
            {project.agents.map((a) => (
              <span key={a.id} className="role-dot brain__dot" style={{ background: ROLES[a.role].color }} title={a.name}>
                <Icon name={ROLES[a.role].icon} size={13} />
              </span>
            ))}
          </span>
          <span className="small muted">Alle Agenten lesen dieselbe Quelle</span>
        </div>

        {selected ? (
          <article className="card brain__doc-view">
            <header className="brain__doc-head">
              <div className="row">
                <h3>{selected.title}</h3>
                {selected.decision && <span className="badge badge--ok">Entscheidung</span>}
              </div>
              {editing ? (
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
              <Markdown source={selected.content} />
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
