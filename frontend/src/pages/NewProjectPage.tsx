import { compileWiki } from "../features/brain/ontology";
import { T } from "../components/T";
import { mockConnector } from "../demo/mockConnector";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { Icon } from "../components/Icon";
import { RoleIcon } from "../components/RoleIcon";
import { Topbar } from "../components/Topbar";
import { buildAgents, newAgent, planTickets, suggestTeam, uid } from "../lib/plan";
import { AvatarPicker } from "../components/AvatarPicker";
import { BrandIcon } from "../components/BrandIcon";
import { McpSettings, SettingsGlyph, defaultMcpConfig } from "../components/McpSettings";
import { CONNECTORS, PRIORITIES, ROLES, ROLE_ORDER } from "../lib/roles";
import { translate, useT } from "../lib/i18n";
import { navigate } from "../lib/router";
import { logEntry, useStore } from "../lib/store";
import type { Agent, BrainDoc, ConnectorId, McpConfig, Priority, Project, Role, Source, Ticket } from "../lib/types";
import "./new-project.css";

const STEPS = ["Projekt & Wissen", "Agententeam", "Planung"];
const ACCEPT = [".md", ".txt", ".pdf", ".eml"];
const TEXT_TYPES = [".md", ".txt", ".eml"];
const MAX_COUNT: Record<Role, number> = { pm: 1, frontend: 3, backend: 3, qa: 3 };

const ext = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();
const keyPrefix = (name: string) => name.replace(/[^A-Za-zÄÖÜäöü]/g, "").slice(0, 3).toUpperCase() || "ENS";

export function NewProjectPage() {
  const { addProject } = useStore();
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
  const [configs, setConfigs] = useState<Partial<Record<ConnectorId, McpConfig>>>({});
  const [configuring, setConfiguring] = useState<ConnectorId | null>(null);
  const [notes, setNotes] = useState("");
  const [dragging, setDragging] = useState(false);

  // Step 2: team
  const [counts, setCounts] = useState<Record<Role, number>>({ pm: 1, frontend: 1, backend: 1, qa: 1 });
  const [suggested, setSuggested] = useState<Record<Role, number> | null>(null);
  /** the concrete agents with name and avatar, kept in step with `counts` */
  const [crew, setCrew] = useState<Agent[]>([]);

  // Step 3: tickets
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [autoAssign, setAutoAssign] = useState(true);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftRole, setDraftRole] = useState<Role>("frontend");
  const [draftPriority, setDraftPriority] = useState<Priority>("mittel");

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
    setTimeout(() => {
      const { source, doc } = mockConnector(id);
      setSources((s) => [...s, { ...source, config: configs[id] }]);
      setBrain((b) => [...b, doc]);
      setConnecting((c) => c.filter((x) => x !== id));
    }, 900);
  }

  async function addFiles(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => ACCEPT.includes(ext(f.name)));
    for (const file of files) {
      const content = TEXT_TYPES.includes(ext(file.name))
        ? await file.text()
        : translate("[{name}: Inhalt wird später vom Backend extrahiert]", { name: file.name });
      const source: Source = { id: uid(), kind: "upload", name: file.name, docs: 1 };
      setSources((s) => [...s, source]);
      setBrain((b) => [...b, { id: uid(), title: /^# (.+)$/m.exec(content)?.[1]?.trim() ?? file.name.replace(/\.md$/i, ""), path: file.name, content, sourceId: source.id }]);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  }

  function addNotes() {
    const text = notes.trim();
    if (!text) return;
    const source: Source = { id: uid(), kind: "text", name: translate("Eigene Beschreibung"), docs: 1 };
    const firstLine = text.split("\n")[0]!;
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

  function goTo(next: number) {
    if (next === 1 && !suggested) {
      const wiki = compileWiki({ brain, sources, client, description, customer: [], tickets: [] });
      const info = [name, ...wiki.map(d => d.doc.title + " " + d.body)].join(" ");
      const team = suggestTeam(info);
      setSuggested(team);
      setCounts(team);
      setCrew(buildAgents(team));
    }
    if (next === 2 && !tickets) {
      setTimeout(() => setTickets((t) => t ?? planTickets(name)), 1200);
    }
    setStep(next);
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

  function updateTicket(id: string, patch: Partial<Ticket>) {
    setTickets((ts) => ts && ts.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  function deleteTicket(id: string) {
    setTickets((ts) => ts && ts.filter((x) => x.id !== id).map((x) => ({ ...x, dependsOn: x.dependsOn.filter((d) => d !== id) })));
  }

  function addTicket() {
    const title = draftTitle.trim();
    if (!title || !tickets) return;
    const next = Math.max(0, ...tickets.map((x) => Number(x.key.split("-").pop()) || 0)) + 1;
    const ticket: Ticket = {
      id: uid(),
      key: `${keyPrefix(name)}-${next}`,
      title,
      description: "",
      role: draftRole,
      priority: draftPriority,
      status: "backlog",
      createdBy: "user",
      dependsOn: [],
    };
    setTickets([...tickets, ticket]);
    setDraftTitle("");
  }

  function start() {
    if (!tickets) return;
    const agents = (crew.length ? crew : buildAgents(counts)).map((a) => ({ ...a, name: a.name.trim() || translate(ROLES[a.role].label) }));
    const finalTickets = tickets.map((x) => {
      const agent = agents.find((a) => a.role === x.role);
      return autoAssign && agent ? { ...x, assignee: { kind: "agent" as const, id: agent.id } } : x;
    });
    const planned = tickets.filter((x) => x.createdBy === "pm").length;
    const pmName = agents.find((a) => a.role === "pm")?.name ?? "PM";
    const project: Project = {
      id: uid(),
      name: name.trim(),
      client: client.trim(),
      description: description.trim(),
      createdAt: Date.now(),
      sources,
      brain,
      agents,
      members: [],
      tickets: finalTickets,
      questions: [],
      log: [logEntry(pmName, translate("{name} hat {n} Tickets geplant", { name: pmName, n: planned }), "agent")],
      customer: [],
    };
    addProject(project);
    navigate(`/p/${project.id}/board`);
  }

  const sourceName = (doc: BrainDoc) => {
    const src = sources.find((s) => s.id === doc.sourceId);
    if (src?.connector) return t(CONNECTORS[src.connector].label);
    if (src?.kind === "text") return t("Eigene Beschreibung");
    return src?.name ?? t("Manuell");
  };
  const sourceOf = (doc: BrainDoc) => sources.find((s) => s.id === doc.sourceId);
  const sourceKind = (doc: BrainDoc) => sourceOf(doc)?.kind;
  const ticketKey = (id: string) => tickets?.find((x) => x.id === id)?.key;
  const totalAgents = ROLE_ORDER.reduce((n, r) => n + counts[r], 0);

  return (
    <div className="page">
      <Topbar>
        <span className="topbar__project"><T k="Neues Projekt" /></span>
      </Topbar>
      <div className="workspace" ref={scroller}>
        <main className="container np">
          <div className="page-head">
            <div>
              <h1>{t("Neues Projekt anlegen")}</h1>
              <p className="muted">{t("Wissen sammeln, Agententeam wählen, Tickets planen lassen.")}</p>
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
                    <input
                      value={name}
                      autoFocus
                      placeholder={t("z. B. Bistro Wien Reservierung")}
                      onChange={(e) => {
                        setName(e.target.value);
                        setTickets(null);
                      }}
                    />
                  </label>
                  <label className="field">
                    {t("Kunde")}
                    <input value={client} placeholder={t("z. B. Bistro Wien GmbH")} onChange={(e) => setClient(e.target.value)} />
                  </label>
                </div>
                <label className="field">
                  {t("Beschreibung")}
                  <textarea
                    value={description}
                    placeholder={t("Was soll gebaut werden? Ziele, Nutzer, wichtige Regeln…")}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              </section>

              <section className="card np-section">
                <div>
                  <h2>{t("Quellen für das Second Brain")}</h2>
                  <p className="muted np-lead">{t("Alles, was hier landet, steht allen Agenten als Projektwissen zur Verfügung.")}</p>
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
                      <span className="muted small">.md, .txt, .pdf, .eml</span>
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
                  <p className="muted np-empty">{t("Noch keine Quellen. Verbinde einen Connector, lade Dateien hoch oder beschreibe das Projekt selbst.")}</p>
                ) : (
                  <ul className="np-list">
                    {brain.map((d) => (
                      <li key={d.id} className="np-list__item">
                        {sourceOf(d)?.connector ? (
                          <BrandIcon id={sourceOf(d)!.connector!} size={22} />
                        ) : (
                          <span className="np-list__kind" title={sourceKind(d) === "upload" ? t("Hochgeladene Datei") : t("Eigene Notiz")}>
                            <Icon name={sourceKind(d) === "upload" ? "attach_file" : "ink_pen"} size={18} />
                          </span>
                        )}
                        <span className="np-list__title">{d.title}</span>
                        <span className="muted small">{sourceName(d)}</span>
                        {sourceKind(d) !== "mcp" && (
                          <button className="btn btn--ghost btn--sm" onClick={() => removeDoc(d)} aria-label={t("Entfernen")} title={t("Entfernen")}>
                            ×
                          </button>
                        )}
                      </li>
                    ))}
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
                {suggested && (
                  <div className="np-hint">
                    <Icon name="lightbulb" />
                    <div>
                      <strong>{t("Vorschlag anhand der Projektinformationen")}</strong>
                      <p className="muted">{teamReason(suggested)}</p>
                    </div>
                  </div>
                )}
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
                          <button className="btn btn--sm" disabled={counts[role] <= 1} onClick={() => changeCount(role, -1)} aria-label={t("Weniger")}>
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
                  <p className="muted np-lead">{t("Gib jedem Agenten einen Namen und wähle sein Aussehen. Beides kannst du später auf dem Board ändern.")}</p>
                </div>
                <div className="np-crew">
                  {ROLE_ORDER.flatMap((role) => crew.filter((a) => a.role === role)).map((a) => (
                    <AvatarPicker key={a.id} agent={a} onChange={(patch) => updateAgent(a.id, patch)} />
                  ))}
                </div>
              </section>
            </div>
          )}

          {step === 2 && (
            <div className="np-body">
              {!tickets ? (
                <section className="card np-section np-planning">
                  <span className="spinner spinner--lg" aria-hidden="true" />
                  <strong>{t("PM-Agent plant Tickets…")}</strong>
                  <span className="muted">{t("Liest das Second Brain und zerlegt das Projekt in Aufgaben.")}</span>
                </section>
              ) : (
                <>
                  <section className="card np-section">
                    <div className="row np-between">
                      <div>
                        <h2>{t("Geplante Tickets")}</h2>
                        <p className="muted np-lead">{t("Vom PM-Agent vorgeschlagen. Prüfe Prioritäten, lösche oder ergänze Tickets.")}</p>
                      </div>
                      <label className="row np-check">
                        <input type="checkbox" checked={autoAssign} onChange={(e) => setAutoAssign(e.target.checked)} />
                        <T k="Automatisch an Agenten zuweisen" />
                      </label>
                    </div>
                    <table className="np-table">
                      <thead>
                        <tr>
                          <th>
                            <T k="Key" />
                          </th>
                          <th>
                            <T k="Titel" />
                          </th>
                          <th>
                            <T k="Rolle" />
                          </th>
                          <th>
                            <T k="Priorität" />
                          </th>
                          <th>
                            <T k="Abhängig von" />
                          </th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {tickets.map((tk) => (
                          <tr key={tk.id}>
                            <td className="np-key">{tk.key}</td>
                            <td>
                              {tk.title}
                              {tk.createdBy === "user" && <span className="badge np-mine">
                                  <T k="manuell" />
                                </span>}
                            </td>
                            <td>
                              <span className="row">
                                <RoleIcon role={tk.role} size={20} />
                                <T k={ROLES[tk.role].label} />
                              </span>
                            </td>
                            <td>
                              <select
                                className={`np-prio np-prio--${tk.priority}`}
                                value={tk.priority}
                                aria-label={t("Priorität")}
                                onChange={(e) => updateTicket(tk.id, { priority: e.target.value as Priority })}
                              >
                                {PRIORITIES.map((p) => (
                                  <option key={p} value={p}>
                                    {t(p)}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="muted">{tk.dependsOn.map(ticketKey).filter(Boolean).join(", ") || "–"}</td>
                            <td>
                              <button className="btn btn--ghost btn--sm" onClick={() => deleteTicket(tk.id)} aria-label={t("Ticket löschen")} title={t("Ticket löschen")}>
                                ×
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>

                  <section className="card np-section">
                    <h3>{t("Ticket manuell hinzufügen")}</h3>
                    <form
                      className="np-add"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addTicket();
                      }}
                    >
                      <label className="field np-add__title">
                        <T k="Titel" />
                        <input value={draftTitle} placeholder={t("z. B. Impressum-Seite ergänzen")} onChange={(e) => setDraftTitle(e.target.value)} />
                      </label>
                      <label className="field">
                        <T k="Rolle" />
                        <select value={draftRole} onChange={(e) => setDraftRole(e.target.value as Role)}>
                          {ROLE_ORDER.map((r) => (
                            <option key={r} value={r}>
                              {t(ROLES[r].label)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <T k="Priorität" />
                        <select value={draftPriority} onChange={(e) => setDraftPriority(e.target.value as Priority)}>
                          {PRIORITIES.map((p) => (
                            <option key={p} value={p}>
                              {t(p)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button className="btn" type="submit" disabled={!draftTitle.trim()}>
                        + <T k="Hinzufügen" />
                      </button>
                    </form>
                  </section>
                </>
              )}
            </div>
          )}

          <footer className="np-footer">
            <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>
              <T k="Zurück" />
            </button>
            <span className="muted small">
              <T k="Schritt {n} von {total}" vars={{ n: step + 1, total: STEPS.length }} />
            </span>
            {step < 2 ? (
              <button className="btn btn--primary" disabled={!name.trim()} onClick={() => goTo(step + 1)}>
                <T k="Weiter" />
              </button>
            ) : (
              <button className="btn btn--ok" disabled={!tickets} onClick={start}>
                <Icon name="bolt" /> <T k="Projekt starten" />
              </button>
            )}
          </footer>
        </main>
      </div>
    </div>
  );
}

function teamReason(team: Record<Role, number>): string {
  const parts: string[] = [];
  if (team.frontend > 1) parts.push(translate("viele Oberflächen-Themen erkannt, daher 2 Frontend-Agenten"));
  if (team.backend > 1) parts.push(translate("viele Daten- und Schnittstellen-Themen erkannt, daher 2 Backend-Agenten"));
  if (team.qa > 1) parts.push(translate("großer Umfang, daher ein zweiter QA-Agent"));
  if (parts.length === 0) return translate("Überschaubarer Umfang: das Standardteam mit je einem Agenten pro Rolle reicht.");
  const text = parts.join("; ");
  return text[0]!.toUpperCase() + text.slice(1) + ".";
}
