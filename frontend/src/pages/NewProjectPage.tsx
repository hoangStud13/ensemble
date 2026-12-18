import { compileWiki } from "../features/brain/ontology";
import { mockConnector } from "../demo/mockConnector";
import { useState, type DragEvent } from "react";
import { Icon } from "../components/Icon";
import { Topbar } from "../components/Topbar";
import { buildAgents, newAgent, planTickets, suggestTeam, uid } from "../lib/plan";
import { AvatarPicker } from "../components/AvatarPicker";
import { BrandIcon } from "../components/BrandIcon";
import { CONNECTORS, PRIORITIES, ROLES, ROLE_ORDER } from "../lib/roles";
import { navigate } from "../lib/router";
import { logEntry, useStore } from "../lib/store";
import type { Agent, BrainDoc, ConnectorId, Priority, Project, Role, Source, Ticket } from "../lib/types";
import "./new-project.css";

const STEPS = ["Projekt & Wissen", "Agententeam", "Planung"];
const ACCEPT = [".md", ".txt", ".pdf", ".eml"];
const TEXT_TYPES = [".md", ".txt", ".eml"];
const MAX_COUNT: Record<Role, number> = { pm: 1, frontend: 3, backend: 3, qa: 3 };

const ext = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();
const keyPrefix = (name: string) => name.replace(/[^A-Za-zÄÖÜäöü]/g, "").slice(0, 3).toUpperCase() || "ENS";

export function NewProjectPage() {
  const { addProject } = useStore();
  const [step, setStep] = useState(0);

  // Step 1: project and Second Brain
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [description, setDescription] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const [brain, setBrain] = useState<BrainDoc[]>([]);
  const [connecting, setConnecting] = useState<ConnectorId[]>([]);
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
      setSources((s) => [...s, source]);
      setBrain((b) => [...b, doc]);
      setConnecting((c) => c.filter((x) => x !== id));
    }, 900);
  }

  async function addFiles(list: FileList | null) {
    const files = Array.from(list ?? []).filter((f) => ACCEPT.includes(ext(f.name)));
    for (const file of files) {
      const content = TEXT_TYPES.includes(ext(file.name))
        ? await file.text()
        : `[${file.name}: Inhalt wird später vom Backend extrahiert]`;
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
    const source: Source = { id: uid(), kind: "text", name: "Eigene Beschreibung", docs: 1 };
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
    setTickets((ts) => ts && ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }

  function deleteTicket(id: string) {
    setTickets((ts) => ts && ts.filter((t) => t.id !== id).map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== id) })));
  }

  function addTicket() {
    const title = draftTitle.trim();
    if (!title || !tickets) return;
    const next = Math.max(0, ...tickets.map((t) => Number(t.key.split("-").pop()) || 0)) + 1;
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
    const agents = (crew.length ? crew : buildAgents(counts)).map((a) => ({ ...a, name: a.name.trim() || ROLES[a.role].label }));
    const finalTickets = tickets.map((t) => {
      const agent = agents.find((a) => a.role === t.role);
      return autoAssign && agent ? { ...t, assignee: { kind: "agent" as const, id: agent.id } } : t;
    });
    const planned = tickets.filter((t) => t.createdBy === "pm").length;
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
      log: [logEntry(pmName, `${pmName} hat ${planned} Tickets geplant`, "agent")],
      customer: [],
    };
    addProject(project);
    navigate(`/p/${project.id}/board`);
  }

  const sourceName = (doc: BrainDoc) => sources.find((s) => s.id === doc.sourceId)?.name ?? "Manuell";
  const sourceKind = (doc: BrainDoc) => sources.find((s) => s.id === doc.sourceId)?.kind;
  const ticketKey = (id: string) => tickets?.find((t) => t.id === id)?.key;
  const totalAgents = ROLE_ORDER.reduce((n, r) => n + counts[r], 0);

  return (
    <div className="page">
      <Topbar>
        <span className="topbar__project">Neues Projekt</span>
      </Topbar>
      <div className="workspace">
        <main className="container np">
          <div className="page-head">
            <div>
              <h1>Neues Projekt anlegen</h1>
              <p className="muted">Wissen sammeln, Agententeam wählen, Tickets planen lassen.</p>
            </div>
            <button className="btn btn--ghost" onClick={() => navigate("/projects")}>
              Abbrechen
            </button>
          </div>

          <ol className="np-stepper">
            {STEPS.map((label, i) => (
              <li key={label} className={`np-step${i === step ? " np-step--active" : ""}${i < step ? " np-step--done" : ""}`}>
                <button disabled={i >= step} onClick={() => setStep(i)}>
                  <span className="np-step__num">{i < step ? <Icon name="check_circle" size={16} /> : i + 1}</span>
                  {label}
                </button>
              </li>
            ))}
          </ol>

          {step === 0 && (
            <div className="np-body">
              <section className="card np-section">
                <h2>Projekt</h2>
                <div className="np-grid">
                  <label className="field">
                    Projektname *
                    <input
                      value={name}
                      autoFocus
                      placeholder="z. B. Bistro Wien Reservierung"
                      onChange={(e) => {
                        setName(e.target.value);
                        setTickets(null);
                      }}
                    />
                  </label>
                  <label className="field">
                    Kunde
                    <input value={client} placeholder="z. B. Bistro Wien GmbH" onChange={(e) => setClient(e.target.value)} />
                  </label>
                </div>
                <label className="field">
                  Beschreibung
                  <textarea
                    value={description}
                    placeholder="Was soll gebaut werden? Ziele, Nutzer, wichtige Regeln…"
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              </section>

              <section className="card np-section">
                <div>
                  <h2>Quellen für das Second Brain</h2>
                  <p className="muted np-lead">Alles, was hier landet, steht allen Agenten als Projektwissen zur Verfügung.</p>
                </div>

                <h3 className="np-sub">
                  <Icon name="join" /> MCP-Connectoren · Beispieldaten aus Bistro Wien
                </h3>
                <div className="np-connectors">
                  {(Object.keys(CONNECTORS) as ConnectorId[]).map((id) => {
                    const c = CONNECTORS[id];
                    const src = connectedSource(id);
                    const busy = connecting.includes(id);
                    return (
                      <button
                        key={id}
                        className={`np-connector${src ? " np-connector--on" : ""}`}
                        onClick={() => toggleConnector(id)}
                        disabled={busy}
                        title={src ? "Klicken zum Trennen" : "Beispiel laden"}
                      >
                        <BrandIcon id={id} size={22} />
                        <span className="np-connector__text">
                          <strong>{c.label}</strong>
                          <span className="muted small">{c.hint}</span>
                        </span>
                        <span className={`badge${src ? " badge--ok" : ""}`}>
                          {busy ? "lade…" : src ? `Demo geladen` : "Beispiel laden"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="np-grid">
                  <div>
                    <h3 className="np-sub">
                      <Icon name="arrow_upload_progress" /> Dateien hochladen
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
                        Dateien hierher ziehen oder <u>auswählen</u>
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
                      <Icon name="ink_pen" /> Selbst beschreiben
                    </h3>
                    <label className="field">
                      <textarea
                        value={notes}
                        placeholder="Regeln, Beschlüsse, Kontext… z. B. „Ab 13 Gästen Telefonnummer anzeigen.“"
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </label>
                    <button className="btn btn--sm" disabled={!notes.trim()} onClick={addNotes}>
                      + Als Notiz übernehmen
                    </button>
                  </div>
                </div>
              </section>

              <section className="card np-section">
                <div className="row np-between">
                  <h2>
                    <Icon name="cognition" /> Second Brain
                  </h2>
                  <span className="badge">{brain.length} Einträge</span>
                </div>
                {brain.length === 0 ? (
                  <p className="muted np-empty">Noch keine Quellen. Verbinde einen Connector, lade Dateien hoch oder beschreibe das Projekt selbst.</p>
                ) : (
                  <ul className="np-list">
                    {brain.map((d) => (
                      <li key={d.id} className="np-list__item">
                        <Icon name={sourceKind(d) === "mcp" ? "join" : sourceKind(d) === "upload" ? "attach_file" : "ink_pen"} />
                        <span className="np-list__title">{d.title}</span>
                        <span className="muted small">{sourceName(d)}</span>
                        {sourceKind(d) !== "mcp" && (
                          <button className="btn btn--ghost btn--sm" onClick={() => removeDoc(d)} aria-label="Entfernen">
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
                    <h2>Software-Factory-Team</h2>
                    <p className="muted np-lead">Standardteam aus PM, Frontend, Backend und QA. Die Anzahl kannst du anpassen.</p>
                  </div>
                  <span className="badge">{totalAgents} Agenten</span>
                </div>
                {suggested && (
                  <div className="np-hint">
                    <Icon name="lightbulb" />
                    <div>
                      <strong>Vorschlag anhand der Projektinformationen</strong>
                      <p className="muted">{teamReason(suggested)}</p>
                    </div>
                  </div>
                )}
                <div className="np-roles">
                  {ROLE_ORDER.map((role) => {
                    const r = ROLES[role];
                    return (
                      <div key={role} className="np-role">
                        <span className="role-dot np-role__icon" style={{ background: r.color }}>
                          <Icon name={r.icon} size={18} />
                        </span>
                        <h3>{r.label}-Agent</h3>
                        <p className="muted small">{r.duty}</p>
                        <div className="np-counter">
                          <button className="btn btn--sm" disabled={counts[role] <= 1} onClick={() => changeCount(role, -1)} aria-label="Weniger">
                            −
                          </button>
                          <span>{counts[role]}</span>
                          <button
                            className="btn btn--sm"
                            disabled={counts[role] >= MAX_COUNT[role]}
                            onClick={() => changeCount(role, 1)}
                            aria-label="Mehr"
                          >
                            +
                          </button>
                        </div>
                        {role === "pm" && <span className="muted small">immer genau einer</span>}
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="card np-section">
                <div>
                  <h2>Dein Team</h2>
                  <p className="muted np-lead">Gib jedem Agenten einen Namen und wähle sein Aussehen. Beides kannst du später auf dem Board ändern.</p>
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
                  <span className="role-dot np-pulse" style={{ background: ROLES.pm.color }}>
                    <Icon name={ROLES.pm.icon} size={18} />
                  </span>
                  <strong>PM-Agent plant Tickets…</strong>
                  <span className="muted">Liest das Second Brain und zerlegt das Projekt in Aufgaben.</span>
                </section>
              ) : (
                <>
                  <section className="card np-section">
                    <div className="row np-between">
                      <div>
                        <h2>Geplante Tickets</h2>
                        <p className="muted np-lead">Vom PM-Agent vorgeschlagen. Prüfe Prioritäten, lösche oder ergänze Tickets.</p>
                      </div>
                      <label className="row np-check">
                        <input type="checkbox" checked={autoAssign} onChange={(e) => setAutoAssign(e.target.checked)} />
                        Automatisch an Agenten zuweisen
                      </label>
                    </div>
                    <table className="np-table">
                      <thead>
                        <tr>
                          <th>Key</th>
                          <th>Titel</th>
                          <th>Rolle</th>
                          <th>Priorität</th>
                          <th>Abhängig von</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {tickets.map((t) => (
                          <tr key={t.id}>
                            <td className="np-key">{t.key}</td>
                            <td>
                              {t.title}
                              {t.createdBy === "user" && <span className="badge np-mine">manuell</span>}
                            </td>
                            <td>
                              <span className="row">
                                <span className="role-dot" style={{ background: ROLES[t.role].color }}>
                                  <Icon name={ROLES[t.role].icon} size={12} />
                                </span>
                                {ROLES[t.role].label}
                              </span>
                            </td>
                            <td>
                              <select
                                className={`np-prio np-prio--${t.priority}`}
                                value={t.priority}
                                onChange={(e) => updateTicket(t.id, { priority: e.target.value as Priority })}
                              >
                                {PRIORITIES.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="muted">{t.dependsOn.map(ticketKey).filter(Boolean).join(", ") || "–"}</td>
                            <td>
                              <button className="btn btn--ghost btn--sm" onClick={() => deleteTicket(t.id)} aria-label="Ticket löschen">
                                ×
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>

                  <section className="card np-section">
                    <h3>Ticket manuell hinzufügen</h3>
                    <form
                      className="np-add"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addTicket();
                      }}
                    >
                      <label className="field np-add__title">
                        Titel
                        <input value={draftTitle} placeholder="z. B. Impressum-Seite ergänzen" onChange={(e) => setDraftTitle(e.target.value)} />
                      </label>
                      <label className="field">
                        Rolle
                        <select value={draftRole} onChange={(e) => setDraftRole(e.target.value as Role)}>
                          {ROLE_ORDER.map((r) => (
                            <option key={r} value={r}>
                              {ROLES[r].label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        Priorität
                        <select value={draftPriority} onChange={(e) => setDraftPriority(e.target.value as Priority)}>
                          {PRIORITIES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button className="btn" type="submit" disabled={!draftTitle.trim()}>
                        + Hinzufügen
                      </button>
                    </form>
                  </section>
                </>
              )}
            </div>
          )}

          <footer className="np-footer">
            <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>
              Zurück
            </button>
            <span className="muted small">
              Schritt {step + 1} von {STEPS.length}
            </span>
            {step < 2 ? (
              <button className="btn btn--primary" disabled={!name.trim()} onClick={() => goTo(step + 1)}>
                Weiter
              </button>
            ) : (
              <button className="btn btn--ok" disabled={!tickets} onClick={start}>
                <Icon name="bolt" /> Projekt starten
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
  if (team.frontend > 1) parts.push("viele Oberflächen-Themen erkannt, daher 2 Frontend-Agenten");
  if (team.backend > 1) parts.push("viele Daten- und Schnittstellen-Themen erkannt, daher 2 Backend-Agenten");
  if (team.qa > 1) parts.push("großer Umfang, daher ein zweiter QA-Agent");
  if (parts.length === 0) return "Überschaubarer Umfang: das Standardteam mit je einem Agenten pro Rolle reicht.";
  const text = parts.join("; ");
  return text[0]!.toUpperCase() + text.slice(1) + ".";
}
