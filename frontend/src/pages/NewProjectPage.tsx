// Project wizard: name, client, the prompt for the PM agent, context for the Second Brain, and the
// agent team. On submit the project is created on the server; the PM agent then plans the tickets
// live on the board.
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { ContextDoc, ProjectCreate } from "../../../shared/api";
import { AvatarPicker } from "../components/AvatarPicker";
import { BrandIcon } from "../components/BrandIcon";
import { Icon } from "../components/Icon";
import { McpSettings, SettingsGlyph, defaultMcpConfig } from "../components/McpSettings";
import { RoleIcon } from "../components/RoleIcon";
import { T } from "../components/T";
import { Topbar } from "../components/Topbar";
import { mockConnector, sourceLabel } from "../demo/mockConnector";
import { api, errorMessage } from "../lib/api";
import { useT } from "../lib/i18n";
import { buildAgents, newAgent, uid } from "../lib/plan";
import { CONNECTORS, ROLES, ROLE_ORDER } from "../lib/roles";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";
import type { Agent, BrainDoc, ConnectorId, McpConfig, Role, Source } from "../lib/types";
import "./new-project.css";

const STEPS = ["Projekt & Wissen", "Agententeam"];
/** Read in the browser as text and sent as context documents. */
const ACCEPT = [".md", ".txt", ".eml", ".csv", ".json", ".html"];
const MAX_FILE_BYTES = 200_000;
const MAX_COUNT: Record<Role, number> = { pm: 1, frontend: 3, backend: 3, qa: 3 };
const DEFAULT_TEAM: Record<Role, number> = { pm: 1, frontend: 1, backend: 1, qa: 1 };

const ext = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();

/** The server derives a document path from the title, so equal titles would overwrite each other. */
function uniqueTitles(docs: ContextDoc[]): ContextDoc[] {
  const seen = new Map<string, number>();
  return docs.map((d) => {
    const n = (seen.get(d.title) ?? 0) + 1;
    seen.set(d.title, n);
    return n === 1 ? d : { ...d, title: `${d.title} (${n})` };
  });
}

export function NewProjectPage() {
  const { refreshProjects } = useStore();
  const t = useT();
  const [step, setStep] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  // every step starts at the top
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [step]);

  // Step 1: project and Second Brain
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [description, setDescription] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const [brain, setBrain] = useState<BrainDoc[]>([]);
  const [connecting, setConnecting] = useState<ConnectorId[]>([]);
  /** MCP settings are a local choice in this wizard: connectors are mocked and no token is ever stored or sent. */
  const [configs, setConfigs] = useState<Partial<Record<ConnectorId, McpConfig>>>({});
  const [configuring, setConfiguring] = useState<ConnectorId | null>(null);
  const [notes, setNotes] = useState("");
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  // Step 2: team
  const [counts, setCounts] = useState<Record<Role, number>>(DEFAULT_TEAM);
  /** the concrete agents with name and avatar, kept in step with `counts` */
  const [crew, setCrew] = useState<Agent[]>(() => buildAgents(DEFAULT_TEAM));

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const connectedSource = (id: ConnectorId) => sources.find((s) => s.connector === id);

  function toggleConnector(id: ConnectorId) {
    const existing = connectedSource(id);
    if (existing) {
      setSources((s) => s.filter((x) => x.id !== existing.id));
      setBrain((b) => b.filter((d) => d.sourceId !== existing.id));
      return;
    }
    if (connecting.includes(id)) return;
    setConnecting((c) => [...c, id]);
    // Connectors are mocked: a short delay, then one sample document.
    setTimeout(() => {
      const { source, doc } = mockConnector(id);
      setSources((s) => [...s, { ...source, config: configs[id] }]);
      setBrain((b) => [...b, doc]);
      setConnecting((c) => c.filter((x) => x !== id));
    }, 900);
  }

  async function addFiles(list: FileList | null) {
    setFileError(null);
    const all = Array.from(list ?? []);
    const skipped = all.filter((f) => !ACCEPT.includes(ext(f.name)) || f.size > MAX_FILE_BYTES).map((f) => f.name);
    for (const file of all.filter((f) => !skipped.includes(f.name))) {
      const content = await file.text();
      const source: Source = { id: uid(), kind: "upload", name: file.name, docs: 1 };
      setSources((s) => [...s, source]);
      setBrain((b) => [
        ...b,
        { id: uid(), title: /^# (.+)$/m.exec(content)?.[1]?.trim() ?? file.name.replace(/\.[^.]+$/, ""), path: file.name, content, sourceId: source.id },
      ]);
    }
    if (skipped.length) setFileError(t("Nicht übernommen (nur Textdateien bis 200 KB): {files}", { files: skipped.join(", ") }));
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  }

  function addNotes() {
    const text = notes.trim();
    if (!text) return;
    const source: Source = { id: uid(), kind: "text", name: "Eigene Beschreibung", docs: 1 };
    const firstLine = text.split("\n")[0]!.replace(/^#+\s*/, "");
    setSources((s) => [...s, source]);
    setBrain((b) => [
      ...b,
      { id: uid(), title: firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine, content: text, sourceId: source.id },
    ]);
    setNotes("");
  }

  function removeDoc(doc: BrainDoc) {
    setBrain((b) => b.filter((d) => d.id !== doc.id));
    setSources((s) => s.filter((x) => x.id !== doc.sourceId));
  }

  function changeCount(role: Role, delta: number) {
    const next = Math.min(MAX_COUNT[role], Math.max(1, counts[role] + delta));
    if (next === counts[role]) return;
    setCounts({ ...counts, [role]: next });
    setCrew((c) => {
      const ofRole = c.filter((a) => a.role === role);
      if (next > ofRole.length) return [...c, newAgent(role, ofRole.length)];
      const drop = ofRole[ofRole.length - 1];
      return c.filter((a) => a !== drop);
    });
  }

  function updateAgent(id: string, patch: Partial<Agent>) {
    setCrew((c) => c.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    const context = uniqueTitles(
      brain.filter((d) => d.content.trim()).map((d) => ({ title: d.title, content: d.content, source: sourceLabel(sourceOf(d)) })),
    );
    const input: ProjectCreate = {
      name: name.trim(),
      client: client.trim(),
      description: description.trim(),
      context,
      team: ROLE_ORDER.flatMap((role) => crew.filter((a) => a.role === role)).map((a) => ({
        role: a.role,
        name: a.name.trim() || ROLES[a.role].label,
        avatar: a.avatar,
      })),
    };
    try {
      // Where each document came from travels with it (ContextDoc.source), so every member sees it.
      const state = await api.createProject(input);
      void refreshProjects();
      navigate(`/p/${state.projectId}/board`);
    } catch (err) {
      setSubmitError(errorMessage(err));
      setSubmitting(false);
    }
  }

  const sourceOf = (doc: BrainDoc) => sources.find((s) => s.id === doc.sourceId);
  const sourceKind = (doc: BrainDoc) => sourceOf(doc)?.kind;
  const sourceName = (doc: BrainDoc) => {
    const src = sourceOf(doc);
    if (src?.connector) return t(CONNECTORS[src.connector].label);
    if (src?.kind === "text") return t("Eigene Beschreibung");
    return src?.name ?? t("Manuell");
  };
  const totalAgents = ROLE_ORDER.reduce((n, r) => n + counts[r], 0);
  const canContinue = Boolean(name.trim() && description.trim());

  return (
    <div className="page">
      <Topbar>
        <span className="topbar__project">
          <T k="Neues Projekt" />
        </span>
      </Topbar>
      <div className="workspace" ref={scroller}>
        <main className="container np">
          <div className="page-head">
            <div>
              <h1>{t("Neues Projekt anlegen")}</h1>
              <p className="muted">{t("Auftrag beschreiben, Wissen sammeln, Agententeam wählen. Die Tickets plant danach der PM-Agent.")}</p>
            </div>
            <button className="btn btn--ghost" onClick={() => navigate("/projects")}>
              <T k="Abbrechen" />
            </button>
          </div>

          <ol className="np-stepper">
            {STEPS.map((label, i) => (
              <li key={label} className={`np-step${i === step ? " np-step--active" : ""}${i < step ? " np-step--done" : ""}`}>
                <button disabled={i >= step} onClick={() => setStep(i)}>
                  <span className="np-step__num">{i < step ? <Icon name="check_circle" size={16} /> : i + 1}</span>
                  <T k={label} />
                </button>
              </li>
            ))}
          </ol>

          {step === 0 && (
            <div className="np-body">
              <section className="card np-section">
                <h2>{t("Projekt")}</h2>
                <div className="np-grid">
                  <label className="field">
                    {t("Projektname")} *
                    <input value={name} autoFocus placeholder={t("z. B. Bistro Wien Reservierung")} onChange={(e) => setName(e.target.value)} />
                  </label>
                  <label className="field">
                    {t("Kunde")}
                    <input value={client} placeholder={t("z. B. Bistro Wien GmbH")} onChange={(e) => setClient(e.target.value)} />
                  </label>
                </div>
                <label className="field">
                  {t("Auftrag an den PM-Agenten")} *
                  <textarea
                    value={description}
                    rows={5}
                    placeholder={t(
                      "Was soll gebaut werden? Ziele, Nutzer, Seiten, wichtige Regeln … Der PM-Agent zerlegt diesen Auftrag in Tickets.",
                    )}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              </section>

              <section className="card np-section">
                <div>
                  <h2>{t("Quellen für das Second Brain")}</h2>
                  <p className="muted np-lead">
                    {t("Alles, was hier landet, wird im Second Brain gespeichert und bei jedem Agenten-Prompt als Kontext mitgeschickt.")}
                  </p>
                </div>

                <h3 className="np-sub">
                  <Icon name="join" /> <T k="MCP-Connectoren" />
                  <span className="muted small np-sub__note">{t("Beispieldaten aus Bistro Wien")}</span>
                </h3>
                <div className="np-connectors">
                  {(Object.keys(CONNECTORS) as ConnectorId[]).map((id) => {
                    const c = CONNECTORS[id];
                    const src = connectedSource(id);
                    const busy = connecting.includes(id);
                    return (
                      <div key={id} className={`np-connector${src ? " np-connector--on" : ""}${busy ? " np-connector--busy" : ""}`}>
                        <button
                          className="np-connector__main"
                          onClick={() => toggleConnector(id)}
                          disabled={busy}
                          aria-busy={busy}
                          title={src ? t("Klicken zum Trennen") : t("Beispiel laden")}
                        >
                          <BrandIcon id={id} size={22} />
                          <span className="np-connector__text">
                            <strong>
                              <T k={c.label} />
                            </strong>
                            <span className="muted small np-connector__hint">{configs[id]?.scope || <T k={c.hint} />}</span>
                          </span>
                          <span className={`badge${src ? " badge--ok" : ""}`}>
                            {busy && <span className="spinner" aria-hidden="true" />}
                            <T k={busy ? "Verbinde" : src ? "Verbunden" : "Verbinden"} />
                          </span>
                        </button>
                        <button
                          className="np-connector__cfg"
                          onClick={() => setConfiguring(id)}
                          aria-label={t("{name} konfigurieren", { name: t(c.label) })}
                          title={t("Einstellungen")}
                        >
                          <SettingsGlyph />
                        </button>
                      </div>
                    );
                  })}
                </div>
                {configuring && (
                  <McpSettings
                    id={configuring}
                    config={configs[configuring] ?? defaultMcpConfig()}
                    onClose={() => setConfiguring(null)}
                    onSave={(config) => {
                      setConfigs((all) => ({ ...all, [configuring]: config }));
                      setSources((all) => all.map((x) => (x.connector === configuring ? { ...x, config } : x)));
                      setConfiguring(null);
                    }}
                  />
                )}

                <div className="np-grid">
                  <div>
                    <h3 className="np-sub">
                      <Icon name="arrow_upload_progress" /> <T k="Dateien hochladen" />
                    </h3>
                    <label
                      className={`np-drop${dragging ? " np-drop--over" : ""}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={onDrop}
                    >
                      <Icon name="attach_file" size={26} />
                      <span>
                        {t("Dateien hierher ziehen oder")} <u>{t("auswählen")}</u>
                      </span>
                      <span className="muted small">{t("Textdateien: {types}", { types: ACCEPT.join(", ") })}</span>
                      <input
                        type="file"
                        multiple
                        accept={ACCEPT.join(",")}
                        onChange={(e) => {
                          void addFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <div className="np-notes">
                    <h3 className="np-sub">
                      <Icon name="ink_pen" /> <T k="Selbst beschreiben" />
                    </h3>
                    <label className="field">
                      <textarea
                        value={notes}
                        placeholder={t("Regeln, Beschlüsse, Kontext… z. B. „Ab 13 Gästen Telefonnummer anzeigen.“")}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </label>
                    <button className="btn btn--sm" disabled={!notes.trim()} onClick={addNotes}>
                      + <T k="Als Notiz übernehmen" />
                    </button>
                  </div>
                </div>
                {fileError && <p className="form-error">{fileError}</p>}
              </section>

              <section className="card np-section">
                <div className="row np-between">
                  <h2>
                    <Icon name="cognition" /> Second Brain
                  </h2>
                  <span className="badge">
                    <T k={brain.length === 1 ? "{n} Eintrag" : "{n} Einträge"} vars={{ n: brain.length }} />
                  </span>
                </div>
                {brain.length === 0 ? (
                  <p className="muted np-empty">
                    {t("Noch keine Quellen. Verbinde einen Connector, lade Dateien hoch oder beschreibe das Projekt selbst.")}
                  </p>
                ) : (
                  <ul className="np-list">
                    {brain.map((d) => {
                      const connector = sourceOf(d)?.connector;
                      return (
                        <li key={d.id} className="np-list__item">
                          {connector ? (
                            <BrandIcon id={connector} size={22} />
                          ) : (
                            <span className="np-list__kind" title={sourceKind(d) === "upload" ? t("Hochgeladene Datei") : t("Eigene Notiz")}>
                              <Icon name={sourceKind(d) === "upload" ? "attach_file" : "ink_pen"} size={18} />
                            </span>
                          )}
                          <span className="np-list__title">{d.title}</span>
                          <span className="muted small">{sourceName(d)}</span>
                          {sourceKind(d) !== "mcp" && (
                            <button
                              className="btn btn--ghost btn--sm"
                              onClick={() => removeDoc(d)}
                              aria-label={t("Entfernen")}
                              title={t("Entfernen")}
                            >
                              ×
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}

          {step === 1 && (
            <div className="np-body">
              <section className="card np-section">
                <div className="row np-between">
                  <div>
                    <h2>{t("Software-Factory-Team")}</h2>
                    <p className="muted np-lead">{t("Standardteam aus PM, Frontend, Backend und QA. Die Anzahl kannst du anpassen.")}</p>
                  </div>
                  <span className="badge">
                    <T k="{n} Agenten" vars={{ n: totalAgents }} />
                  </span>
                </div>
                <div className="np-roles">
                  {ROLE_ORDER.map((role) => {
                    const r = ROLES[role];
                    return (
                      <div key={role} className="np-role">
                        <RoleIcon role={role} size={34} className="np-role__icon" />
                        <h3>
                          <T k="{role}-Agent" vars={{ role: r.label }} />
                        </h3>
                        <p className="muted small">{t(r.duty)}</p>
                        {role === "pm" && <span className="muted small">{t("immer genau einer")}</span>}
                        <div className="np-counter">
                          <button
                            className="btn btn--sm"
                            disabled={counts[role] <= 1}
                            onClick={() => changeCount(role, -1)}
                            aria-label={t("Weniger")}
                          >
                            −
                          </button>
                          <span className="np-counter__n">{counts[role]}</span>
                          <button
                            className="btn btn--sm"
                            disabled={counts[role] >= MAX_COUNT[role]}
                            onClick={() => changeCount(role, 1)}
                            aria-label={t("Mehr")}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="card np-section">
                <div>
                  <h2>{t("Dein Team")}</h2>
                  <p className="muted np-lead">{t("Gib jedem Agenten einen Namen und wähle sein Aussehen. Alle im Projekt sehen dasselbe Team.")}</p>
                </div>
                <div className="np-crew">
                  {ROLE_ORDER.flatMap((role) => crew.filter((a) => a.role === role)).map((a) => (
                    <AvatarPicker key={a.id} agent={a} onChange={(patch) => updateAgent(a.id, patch)} />
                  ))}
                </div>
              </section>

              <div className="np-hint">
                <Icon name="lightbulb" />
                <div>
                  <strong>{t("Was nach dem Anlegen passiert")}</strong>
                  <p className="muted">
                    {t(
                      "Der PM-Agent liest Auftrag und Second Brain und zerlegt das Projekt in Tickets. Du siehst die Planung live auf dem Board, kannst Rückfragen beantworten und lädst dein Team per Link ein.",
                    )}
                  </p>
                </div>
              </div>
            </div>
          )}

          <footer className="np-footer">
            <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>
              <T k="Zurück" />
            </button>
            <span className="muted small">
              <T k="Schritt {n} von {total}" vars={{ n: step + 1, total: STEPS.length }} />
            </span>
            {step < STEPS.length - 1 ? (
              <button
                className="btn btn--primary"
                disabled={!canContinue}
                title={canContinue ? undefined : t("Projektname und Auftrag fehlen noch")}
                onClick={() => setStep(step + 1)}
              >
                <T k="Weiter" />
              </button>
            ) : (
              <button className="btn btn--ok" disabled={!canContinue || submitting} onClick={() => void submit()}>
                <Icon name="bolt" /> <T k={submitting ? "Wird angelegt …" : "Projekt anlegen"} />
              </button>
            )}
          </footer>
          {submitError && (
            <p className="form-error np-submit-error" role="alert">
              {t("Projekt konnte nicht angelegt werden: {error}", { error: submitError })}
            </p>
          )}
        </main>
      </div>
    </div>
  );
}
