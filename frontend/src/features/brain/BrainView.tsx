import { AgentAvatar } from "../../components/AgentAvatar";
import { PageIcon, SourceMark } from "./PageIcon";
import { lazy, Suspense, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { BrandIcon } from "../../components/BrandIcon";
import { McpSettings, SettingsGlyph, defaultMcpConfig } from "../../components/McpSettings";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { mockConnector } from "../../demo/mockConnector";
import { useBuild } from "../../lib/build";
import { CONNECTORS } from "../../lib/roles";
import { useLang, useT } from "../../lib/i18n";
import type { BrainDoc, ConnectorId, McpConfig } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "./markdown";
import { backlinks, compileWiki, relLabel, resolve, findByTitle, NOTE_TYPES, parseDoc, type NoteType, type ParsedDoc } from "./ontology";
import { Overview } from "./Overview";
import { OntologyView } from "./OntologyView";
import { Both } from "./Both";
import { T } from "../../components/T";
import "./brain.css";

const GraphView = lazy(() => import("./GraphView"));

type AddMode = "mcp" | "text" | null;
type Mode = "overview" | "doc" | "graph" | "onto";
type Kind = "context" | "agent" | "decision";

const MODES: { id: Mode; label: string; icon: IconName }[] = [
  { id: "overview", label: "Überblick", icon: "browse_activity" },
  { id: "graph", label: "Graph", icon: "account_tree" },
  { id: "doc", label: "Dokument", icon: "book" },
  { id: "onto", label: "Wiki", icon: "category" },
];

const KIND_LABEL: Record<Kind, string> = { context: "Kontext", agent: "Agent", decision: "Beschluss" };
const KINDS = Object.keys(KIND_LABEL) as Kind[];

export function BrainView({ project }: TabProps) {
  const { brain, busy, uploading, actionError, saveBrainDoc, deleteBrainDoc, upload: uploadFile } = useBuild();
  const [selection, setSelectedId] = useState<string>();
  const [connecting, setConnecting] = useState<ConnectorId[]>([]);
  // MCP settings are a mock like the connectors: kept in this browser, not sent to the server.
  const [configs, setConfigs] = useState<Partial<Record<ConnectorId, McpConfig>>>({});
  const [configuring, setConfiguring] = useState<ConnectorId | null>(null);
  const [kindFilter, setKindFilter] = useState<Kind | null>(null);
  const [query, setQuery] = useState("");
  const [showKinds, setShowKinds] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteType, setNoteType] = useState<NoteType>("notiz");
  const [mode, setMode] = useState<Mode>("overview");
  // Title of a document just sent to the server: opened as soon as it shows up in the knowledge base.
  const [pendingTitle, setPendingTitle] = useState<string | null>(null);
  const t = useT();
  const lang = useLang();

  // The server's documents are the only source; the id is the server path.
  const kinds = useMemo(() => new Map<string, Kind>(brain.map((f) => [f.path, f.kind])), [brain]);
  const docs0: BrainDoc[] = useMemo(
    () => brain.map((f) => ({ id: f.path, path: f.path, title: f.title, content: f.content, kind: f.kind, decision: f.kind === "decision", source: f.source })),
    [brain],
  );
  // project.tickets is a new array on every stream message; recompile (and re-layout the graph) only
  // when a ticket the wiki can refer to really changed.
  const ticketsKey = project.tickets.map((tk) => `${tk.id}\u0000${tk.key}\u0000${tk.status}\u0000${tk.role}\u0000${tk.title}\u0000${tk.description}`).join("\u0001");
  const tickets = useMemo(() => project.tickets, [ticketsKey]); // keyed on content on purpose
  // Compiled in both languages: generated titles are shown language-stable (see Both) and the graph sizes boxes for both.
  const wiki = useMemo(() => {
    const input = { brain: docs0, customer: project.customer, description: project.description, client: project.client, tickets, name: project.name };
    return { de: compileWiki(input, "de"), en: compileWiki(input, "en") };
  }, [docs0, project.customer, project.description, project.client, tickets, project.name]);
  const parsed = wiki[lang];
  const alt = wiki[lang === "de" ? "en" : "de"];
  const titles = useMemo(() => new Map(wiki.de.map((d, i) => [d.doc.id, { de: d.doc.title, en: wiki.en[i]?.doc.title ?? d.doc.title }])), [wiki]);
  const title = (page: ParsedDoc) => {
    const both = titles.get(page.doc.id);
    return both ? <Both {...both} /> : page.doc.title;
  };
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
  const knowledge = docs.filter(({ doc, type }) => !doc.decision && type !== "ticket");
  const ticketPages = docs.filter(({ type }) => type === "ticket");
  const selectedParsed = parsed.find((d) => d.doc.id === selectedId);
  const selected = selectedParsed?.doc;
  const selectedKind = selected ? kindOf(selected.id) : undefined;
  const linkHandler = {
    exists: (title: string) => !!findByTitle(parsed, title),
    open: (title: string) => {
      const hit = findByTitle(parsed, title);
      if (hit) select(hit.doc.id);
      else void createNote(title);
    },
  };
  // A connector counts as connected once the server holds a document from it.
  const unusedConnectors = (Object.keys(CONNECTORS) as ConnectorId[]).filter(
    (c) => !brain.some((f) => f.source === CONNECTORS[c].label),
  );

  /** False when the server refused; the reason is shown through actionError and the input stays. */
  const save = (input: { path?: string; title: string; content: string; source?: string }) => saveBrainDoc(input);

  async function connect(c: ConnectorId) {
    if (connecting.includes(c)) return;
    setConnecting((all) => [...all, c]);
    const { doc } = mockConnector(c);
    try {
      if (await save({ title: doc.title, content: doc.content, source: CONNECTORS[c].label })) {
        setPendingTitle(doc.title);
        setKindFilter(null);
        setQuery("");
        setShowKinds(false);
        setMode("doc");
        setAddMode(null);
      }
    } finally {
      setConnecting((all) => all.filter((x) => x !== c));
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
    const noteName = noteTitle.trim();
    if (!noteName || !noteText.trim()) return;
    if (await save({ title: noteName, content: `---\ntype: ${noteType}\n---\n${noteText}` })) {
      setPendingTitle(noteName);
      setNoteTitle("");
      setNoteText("");
      setMode("doc");
      setEditing(false);
      setAddMode(null);
    }
  }

  /** Clicking a link to a note that does not exist yet creates it, like in Obsidian. */
  async function createNote(noteName: string) {
    const content = `---\ntype: notiz\n---\n# ${noteName}\n\n`;
    if (await save({ title: noteName, content })) {
      setPendingTitle(noteName);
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
    if (!selected || selectedParsed?.generated || !window.confirm(t("„{title}“ aus dem Projektwissen löschen?", { title: selected.title }))) return;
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

  const docItem = (page: ParsedDoc) => {
    const d = page.doc;
    const kind = kindOf(d.id);
    const source = d.source;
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
              {source && <SourceMark source={source} size={13} />}
              <span>{kind ? <T k={KIND_LABEL[kind]} /> : <T k={NOTE_TYPES[page.type].label} />}</span>
              {source && <span>· {source}</span>}
              {page.derived && <span className="brain__auto"><T k="erkannt" /></span>}
            </span>
          </span>
        </button>
      </li>
    );
  };

  // Server rules: generated pages are not stored, decisions and approvals (beschluesse/, freigaben/) are read-only.
  const readOnly = !selectedParsed || selectedParsed.generated || !selectedKind || selected?.decision;

  return (
    <div className="brain">
      <aside className="brain__sources">
        <div className="brain__head">
          <h3>{t("Projektwissen")}</h3>
          <span className="badge" aria-live="polite"><T k="{n} von {total}" vars={{ n: docs.length, total: parsed.length }} /></span>
        </div>
        <p className="small muted">{t("Dieses Wissen geht bei jedem Prompt an alle Agenten mit.")}</p>
        <input type="search" className="brain__search" aria-label={t("Projektwissen durchsuchen")} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Titel und Inhalte durchsuchen")} />
        <button className="brain__source brain__filter" aria-expanded={showKinds} onClick={() => setShowKinds(!showKinds)}>
          <Icon name="cognition" size={18} />
          <span className="brain__source-name">{kindFilter ? <T k={KIND_LABEL[kindFilter]} /> : <T k="Alle Arten" />}</span>
          <span aria-hidden="true">{showKinds ? "▴" : "▾"}</span>
        </button>
        {showKinds && (
          <ul className="brain__list">
            <li>
              <button className={`brain__source${kindFilter === null ? " brain__source--active" : ""}`} onClick={() => { setKindFilter(null); setShowKinds(false); }}>
                <Icon name="cognition" size={16} />
                <span className="brain__source-name"><T k="Alle Arten" /></span>
                <span className="badge">{docs0.length}</span>
              </button>
            </li>
            {KINDS.map((k) => (
              <li key={k}>
                <button
                  className={`brain__source${kindFilter === k ? " brain__source--active" : ""}`}
                  onClick={() => { setKindFilter(k); setShowKinds(false); }}
                >
                  <span className="brain__source-name"><T k={KIND_LABEL[k]} /></span>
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
              <Icon name="arrow_upload_progress" size={14} /> <T k="Datei" />
              <input type="file" multiple accept=".md,.txt,.csv,.json,text/*" hidden disabled={uploading} onChange={(e) => void upload(e)} />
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
                  <button className="brain__connector" onClick={() => void connect(c)} disabled={busy || connecting.includes(c)} aria-busy={connecting.includes(c)}>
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
              <button className="btn btn--primary btn--sm" disabled={busy || !noteTitle.trim() || !noteText.trim()} onClick={() => void saveNote()}>
                <T k="Notiz speichern" />
              </button>
            </div>
          )}
          {actionError && <p className="form-error small" role="alert">{actionError}</p>}
        </div>
        {(q || kindFilter) && (
          <button className="btn btn--ghost btn--sm" onClick={() => { setQuery(""); setKindFilter(null); }}>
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
        {ticketPages.length > 0 && (
          <>
            <h4 className="brain__group">{t("Tickets")}</h4>
            <ul className="brain__list">{ticketPages.map(docItem)}</ul>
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

        {mode === "overview" && <Overview project={project} docs={parsed} onOpen={select} onLink={linkHandler} />}
        {mode === "graph" && (
          <Suspense fallback={<p className="muted">{t("Graph wird geladen …")}</p>}>
            <GraphView docs={parsed} alt={alt} selectedId={selectedId ?? ""} onOpen={select} onCreate={(noteName) => void createNote(noteName)} />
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
                {selectedKind && <span className="badge"><T k={KIND_LABEL[selectedKind]} /></span>}
                {selectedParsed.derived && <span className="badge badge--auto" title={t("Automatisch aus Projektdaten erkannt. Eine Erkennung ist keine Freigabe.")}><T k="erkannt" /></span>}
              </div>
              {readOnly ? null : editing ? (
                <div className="row">
                  <button className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>
                    <T k="Abbrechen" />
                  </button>
                  <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void saveEdit()}>
                    <T k="Speichern" />
                  </button>
                </div>
              ) : (
                <div className="row">
                  <button className="btn btn--sm" onClick={startEdit}>
                    <Icon name="ink_pen" size={14} /> <T k="Bearbeiten" />
                  </button>
                  <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void remove()}>
                    <T k="Löschen" />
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
                  {hit?.doc.source && <SourceMark source={hit.doc.source} size={14} />}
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
