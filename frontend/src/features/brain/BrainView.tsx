import { AgentAvatar } from "../../components/AgentAvatar";
import { PageIcon, SourceMark } from "./PageIcon";
import { lazy, Suspense, useMemo, useState, type ChangeEvent } from "react";
import { BrandIcon } from "../../components/BrandIcon";
import { McpSettings, SettingsGlyph, defaultMcpConfig } from "../../components/McpSettings";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { mockConnector } from "../../demo/mockConnector";
import { CONNECTORS } from "../../lib/roles";
import { logEntry } from "../../lib/store";
import { useLang, useT } from "../../lib/i18n";
import { uid } from "../../lib/plan";
import type { BrainDoc, ConnectorId, McpConfig, Source } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "./markdown";
import { backlinks, compileWiki, relLabel, resolve, findByTitle, NOTE_TYPES, parseDoc, sourceName, type NoteType, type ParsedDoc } from "./ontology";
import { Overview } from "./Overview";
import { OntologyView } from "./OntologyView";
import { Both } from "./Both";
import { T } from "../../components/T";
import "./brain.css";

const GraphView = lazy(() => import("./GraphView"));

type AddMode = "mcp" | "text" | null;
type Mode = "overview" | "doc" | "graph" | "onto";

const MODES: { id: Mode; label: string; icon: IconName }[] = [
  { id: "overview", label: "Überblick", icon: "browse_activity" },
  { id: "graph", label: "Graph", icon: "account_tree" },
  { id: "doc", label: "Dokument", icon: "book" },
  { id: "onto", label: "Wiki", icon: "category" },
];

export function BrainView({ project, update, me }: TabProps) {
  const [selection, setSelectedId] = useState<string>();
  const [connecting, setConnecting] = useState<ConnectorId[]>([]);
  const [configs, setConfigs] = useState<Partial<Record<ConnectorId, McpConfig>>>({});
  const [configuring, setConfiguring] = useState<ConnectorId | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showSources, setShowSources] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<NoteType>("notiz");
  const [mode, setMode] = useState<Mode>("overview");
  const t = useT();
  const lang = useLang();

  // Compiled in both languages: generated titles are shown language-stable (see Both) and the graph sizes boxes for both.
  const wiki = useMemo(() => ({ de: compileWiki(project, "de"), en: compileWiki(project, "en") }),
    [project.brain, project.sources, project.customer, project.description, project.client, project.tickets, project.name]);
  const parsed = wiki[lang];
  const alt = wiki[lang === "de" ? "en" : "de"];
  const titles = useMemo(() => new Map(wiki.de.map((d, i) => [d.doc.id, { de: d.doc.title, en: wiki.en[i]?.doc.title ?? d.doc.title }])), [wiki]);
  const title = (page: ParsedDoc) => {
    const both = titles.get(page.doc.id);
    return both ? <Both {...both} /> : page.doc.title;
  };
  const selectedId = selection ?? parsed.find(d => d.type === "regel")?.doc.id ?? parsed[0].doc.id;
  const source = project.sources.find(s => s.id === sourceFilter);

  const q = query.trim().toLowerCase();
  const docs = parsed.filter(
    ({ doc: d }) =>
      (!sourceFilter || d.sourceId === sourceFilter) &&
      (!q || d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q)),
  );
  const decisions = docs.filter(({ doc }) => doc.decision);
  const knowledge = docs.filter(({ doc, type }) => !doc.decision && type !== "ticket");
  const tickets = docs.filter(({ type }) => type === "ticket");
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
      log: [...p.log, logEntry(me, t("Wiki hinzugefügt: {title}", { title: newDoc.title }), "agent")],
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
    if (connecting.includes(c)) return;
    setConnecting((all) => [...all, c]);
    setTimeout(() => {
      const { source, doc } = mockConnector(c);
      addDoc({ ...source, config: configs[c] }, doc, true);
      setConnecting((all) => all.filter((x) => x !== c));
    }, 900);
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
    const source: Source = existing ?? { id: uid(), kind: "text", name: t("Notizen"), docs: 0 };
    addDoc(source, { title: noteTitle.trim(), content: `---\ntype: ${noteType}\n---\n${noteText}` }, !existing);
    setNoteTitle("");
    setNoteText("");
  }

  /** Clicking a link to a note that does not exist yet creates it, like in Obsidian. */
  function createNote(title: string) {
    const existing = project.sources.find((s) => s.kind === "text");
    const source: Source = existing ?? { id: uid(), kind: "text", name: t("Notizen"), docs: 0 };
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
      log: [...p.log, logEntry(me, t("Wiki bearbeitet: {title}", { title: selected.title }), "agent")],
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
          className={`brain__doc${mode === "doc" && d.id === selectedId ? " brain__doc--active" : ""}${d.decision ? " brain__doc--decision" : ""}`}
          onClick={() => select(d.id)}
        >
          <span className="brain__mark"><PageIcon page={page} /></span>
          <span className="brain__doc-text">
            <span className="brain__doc-title">{title(page)}</span>
            <span className="brain__origin small muted">
              {src && <SourceMark source={src} size={13} />}
              <span>{src ? <Both de={sourceName(src, "de")} en={sourceName(src, "en")} /> : <T k={NOTE_TYPES[page.type].label} />}</span>
              {page.derived && <span className="brain__auto"><T k="erkannt" /></span>}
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
          <h3>{t("Projektwissen")}</h3>
          <span className="badge" aria-live="polite"><T k="{n} von {total}" vars={{ n: docs.length, total: parsed.length }} /></span>
        </div>
        <input type="search" className="brain__search" aria-label={t("Projektwissen durchsuchen")} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Titel und Inhalte durchsuchen")} />
        <button className="brain__source brain__filter" aria-expanded={showSources} onClick={() => setShowSources(!showSources)}>
          {source ? <SourceMark source={source} /> : <Icon name="cognition" size={18} />}
          <span className="brain__source-name">{source ? <Both de={sourceName(source, "de")} en={sourceName(source, "en")} /> : <T k="Alle Quellen" />}</span>
          {!source && project.sources.slice(0, 4).map(s => <SourceMark source={s} key={s.id} />)}
          <span aria-hidden="true">{showSources ? "▴" : "▾"}</span>
        </button>
        {showSources && (
          <ul className="brain__list">
            <li>
              <button className={`brain__source${sourceFilter === null ? " brain__source--active" : ""}`} onClick={() => { setSourceFilter(null); setShowSources(false); }}>
                <Icon name="cognition" size={16} />
                <span className="brain__source-name"><T k="Alle Quellen" /></span>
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
                  <span className="brain__source-name"><Both de={sourceName(s, "de")} en={sourceName(s, "en")} /></span>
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
              <Icon name="arrow_upload_progress" size={14} /> <T k="Datei" />
              <input type="file" accept=".md,.txt,.csv,.json,text/*" hidden onChange={upload} />
            </label>
            <button className={`btn btn--sm${addMode === "text" ? " btn--primary" : ""}`} onClick={() => setAddMode(addMode === "text" ? null : "text")}>
              <Icon name="ink_pen" size={14} /> <T k="Notiz" />
            </button>
          </div>

          {addMode === "mcp" && (
            <div className="brain__panel">
              <span className="small muted">{t("Beispieldaten aus Bistro Wien")}</span>
              {unusedConnectors.length === 0 && <span className="small muted">{t("Alle Konnektoren sind verbunden.")}</span>}
              {unusedConnectors.map((c) => (
                <div key={c} className="brain__connector-row">
                  <button className="brain__connector" onClick={() => connect(c)} disabled={connecting.includes(c)} aria-busy={connecting.includes(c)}>
                    <BrandIcon id={c} size={16} />
                    <span className="brain__connector-text">
                      <strong><T k={CONNECTORS[c].label} /></strong>
                      <span className="small muted">{configs[c]?.scope || <T k={CONNECTORS[c].hint} />}</span>
                    </span>
                    {connecting.includes(c) && <span className="spinner" aria-label={t("Verbinde")} />}
                  </button>
                  <button className="brain__cfg" onClick={() => setConfiguring(c)} aria-label={t("{name} konfigurieren", { name: t(CONNECTORS[c].label) })} title={t("Einstellungen")}>
                    <SettingsGlyph size={15} />
                  </button>
                </div>
              ))}
              {configuring && (
                <McpSettings
                  id={configuring}
                  config={configs[configuring] ?? defaultMcpConfig()}
                  onClose={() => setConfiguring(null)}
                  onSave={(config) => {
                    setConfigs((all) => ({ ...all, [configuring]: config }));
                    setConfiguring(null);
                  }}
                />
              )}
            </div>
          )}

          {addMode === "text" && (
            <div className="brain__panel">
              <label className="field small">
                {t("Titel")}
                <input value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder={t("z. B. Meeting mit Frau Huber")} />
              </label>
              <label className="field small">
                {t("Typ")}
                <select value={noteType} onChange={(e) => setNoteType(e.target.value as NoteType)}>
                  {(Object.keys(NOTE_TYPES) as NoteType[]).map((nt) => (
                    <option key={nt} value={nt}>
                      {t(NOTE_TYPES[nt].label)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field small">
                {t("Inhalt (Markdown, [[Links]] zu anderen Notizen)")}
                <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={t("# Notiz\n\n- Punkt eins")} />
              </label>
              <button className="btn btn--primary btn--sm" disabled={!noteTitle.trim() || !noteText.trim()} onClick={saveNote}>
                <T k="Notiz speichern" />
              </button>
            </div>
          )}
        </div>
        {(q || sourceFilter) && (
          <button className="btn btn--ghost btn--sm" onClick={() => { setQuery(""); setSourceFilter(null); }}>
            <T k="Suche und Filter zurücksetzen" />
          </button>
        )}
        {decisions.length > 0 && (
          <>
            <h4 className="brain__group">{t("Bestätigte Entscheidungen")}</h4>
            <ul className="brain__list">{decisions.map(docItem)}</ul>
          </>
        )}
        {knowledge.length > 0 && (
          <>
            <h4 className="brain__group">{t("Dokumente")}</h4>
            <ul className="brain__list">{knowledge.map(docItem)}</ul>
          </>
        )}
        {tickets.length > 0 && (
          <>
            <h4 className="brain__group">{t("Tickets")}</h4>
            <ul className="brain__list">{tickets.map(docItem)}</ul>
          </>
        )}
        {docs.length === 0 && <p className="small muted">{parsed.length ? t("Keine passenden Dokumente.") : t("Lade eine Datei hoch oder erstelle deine erste Notiz.")}</p>}
      </aside>

      <main className="brain__main">
        <div className="brain__shared">
          <button className="brain__team" onClick={() => setMode("onto")}>
            <span className="brain__portraits">
              {project.agents.slice(0, 5).map(a => <AgentAvatar key={a.id} agent={a} size={30} />)}
            </span>
            <T k="Agentenkontext" />
          </button>
          <button className="btn btn--sm" onClick={() => void import("./wiki").then(m => m.downloadWiki(project, parsed))} title={t("Wiki, Originale und Projektprotokoll als ZIP herunterladen")}>
            <T k="OKF-Export" />
          </button>
          <div className="segmented brain__modes">
            {MODES.map((m) => (
              <button key={m.id} className={mode === m.id ? "is-on" : ""} onClick={() => setMode(m.id)}>
                <Icon name={m.icon} size={14} /> <T k={m.label} />
              </button>
            ))}
          </div>
        </div>

        {mode === "overview" && (
          <Overview project={project} update={update} me={me} docs={parsed} onOpen={select} onLink={linkHandler} />
        )}
        {mode === "graph" && (
          <Suspense fallback={<p className="muted">{t("Graph wird geladen …")}</p>}>
            <GraphView docs={parsed} alt={alt} selectedId={selectedId} onOpen={select} onCreate={createNote} />
          </Suspense>
        )}
        {mode === "onto" && <OntologyView project={project} docs={parsed} titles={titles} onOpen={select} />}

        {mode !== "doc" ? null : selected && selectedParsed ? (
          <article className="card brain__doc-view">
            <header className="brain__doc-head">
              <div className="row">
                <PageIcon page={selectedParsed} size={24} />
                <h3>{title(selectedParsed)}</h3>
                <span className="badge"><T k={NOTE_TYPES[selectedParsed.type].label} /></span>
                {selectedParsed.derived && <span className="badge badge--auto" title={t("Automatisch aus Projektdaten erkannt. Eine Erkennung ist keine Freigabe.")}><T k="erkannt" /></span>}
              </div>
              {selectedParsed.generated || selected.decision ? null : editing ? (
                <div className="row">
                  <button className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>
                    <T k="Abbrechen" />
                  </button>
                  <button className="btn btn--primary btn--sm" onClick={saveEdit}>
                    <T k="Speichern" />
                  </button>
                </div>
              ) : (
                <button className="btn btn--sm" onClick={startEdit}>
                  <Icon name="ink_pen" size={14} /> <T k="Bearbeiten" />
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
                    <summary>{t("Original anzeigen")}</summary>
                    <pre className="brain__raw">{selected.original}</pre>
                  </details>
                )}
                <Markdown source={selectedParsed.body} onLink={linkHandler} />
                <Backlinks items={backlinks(parsed, selectedParsed)} onOpen={select} titles={titles} />
              </>
            )}
          </article>
        ) : (
          <div className="brain__empty muted">
            <Icon name="cognition" size={32} />
            <p>{t("Wähle ein Dokument aus oder füge eine Quelle hinzu.")}</p>
          </div>
        )}
      </main>
    </div>
  );
}

function Properties({ doc, docs, onOpen, links }: { docs: ReturnType<typeof parseDoc>[]; onOpen: (id: string) => void; doc: ReturnType<typeof parseDoc>; links: { open: (t: string) => void; exists: (t: string) => boolean } }) {
  const t = useT();
  if (!doc.tags.length && !doc.props.length && !doc.relations.some((r) => r.rel !== "verlinkt")) return null;
  return (
    <dl className="props">
      {doc.tags.length > 0 && (
        <>
          <dt><T k="Tags" /></dt>
          <dd>
            {doc.tags.map((tag) => (
              <span key={tag} className="props__tag">
                #{tag}
              </span>
            ))}
          </dd>
        </>
      )}
      {doc.props.map(([k, v]) => (
        <div key={k} className="props__row">
          <dt><Both de={relLabel(k, "de")} en={relLabel(k, "en")} /></dt>
          <dd>{v}</dd>
        </div>
      ))}
      {doc.relations
        .filter((r) => r.rel !== "verlinkt")
        .map((r) => {
          const hit = resolve(docs, r);
          return (
            <div key={r.rel + (r.targetId ?? r.target)} className="props__row">
              <dt><Both de={relLabel(r.rel, "de")} en={relLabel(r.rel, "en")} /></dt>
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

function Backlinks({ items, onOpen, titles }: { items: ReturnType<typeof backlinks>; onOpen: (id: string) => void; titles: Map<string, { de: string; en: string }> }) {
  const t = useT();
  return (
    <section className="backlinks">
      <h4>{t("Verbindungen von ({n})", { n: items.length })}</h4>
      {items.length === 0 ? (
        <p className="small muted">{t("Keine anderen Notizen verweisen hierher.")}</p>
      ) : (
        <ul>
          {items.map((b) => (
            <li key={b.from.doc.id + b.rel}>
              <button onClick={() => onOpen(b.from.doc.id)}>
                <PageIcon page={b.from} size={18} />
                <span className="backlinks__title">{titles.has(b.from.doc.id) ? <Both {...titles.get(b.from.doc.id)!} /> : b.from.doc.title}</span>
                <span className="small muted"><Both de={relLabel(b.rel, "de")} en={relLabel(b.rel, "en")} /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
