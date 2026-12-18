import { useEffect, useState } from "react";
import { AgentAvatar, MeAvatar, PersonAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { AGENT_STATUS, COLUMNS, ROLES } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import type { Agent, Assignee, Project, Ticket, TicketStatus } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { AgentName } from "./AgentName";
import "./board.css";
import { dragTicket, useDrop } from "./dnd";
import {
  answerQuestion,
  approveTicket,
  assignTicket,
  assigneeName,
  moveTicket,
  newTicket,
  requestFix,
  editAgent,
} from "./logic";
import { Feed, Orchestrator, TaskPool, commMessages } from "./Orchestrator";
import { PersonFace, useActivity, useMember } from "./People";
import { TicketDialog } from "./TicketDialog";
import { useLang, useT } from "../../lib/i18n";
import { useLiveAgents } from "./useLiveAgents";
import { VoiceAssistant } from "../voice/VoiceAssistant";

type View = "kanban" | "orchestrator";
type RailTab = "questions" | "comm";
const RAIL_OPEN_KEY = "ensemble:questions-open";
const RAIL_TAB_KEY = "ensemble:rail-tab";

export function BoardView({ project, update, me }: TabProps) {
  useLiveAgents(update);
  const t = useT();
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [view, setView] = useState<View>("kanban");
  const [railOpen, setRailOpen] = useState(() => localStorage.getItem(RAIL_OPEN_KEY) !== "0");
  const [tab, setTab] = useState<RailTab>(() => (localStorage.getItem(RAIL_TAB_KEY) === "comm" ? "comm" : "questions"));
  const openQuestions = project.questions.filter((q) => !q.answer).length;

  // messages that arrived while the communication tab was not visible
  const messages = commMessages(project);
  const latest = messages[0]?.at ?? 0;
  const [seen, setSeen] = useState(() => Date.now());
  const showsComm = railOpen && tab === "comm";
  useEffect(() => {
    if (showsComm && latest > seen) setSeen(latest);
  }, [showsComm, latest, seen]);
  const unseen = showsComm ? 0 : messages.filter((e) => e.at > seen).length;

  const setRail = (open: boolean, next = tab) => {
    localStorage.setItem(RAIL_OPEN_KEY, open ? "1" : "0");
    localStorage.setItem(RAIL_TAB_KEY, next);
    setRailOpen(open);
    setTab(next);
  };
  const assign = (ticketId: string, to: Assignee) => update((p) => assignTicket(p, ticketId, to, me));

  const tabs: { id: RailTab; label: string; icon: "add_alert" | "comment_bank"; count: number; warn: boolean }[] = [
    { id: "questions", label: "Rückfragen", icon: "add_alert", count: openQuestions, warn: true },
    { id: "comm", label: "Kommunikation", icon: "comment_bank", count: unseen, warn: false },
  ];

  return (
    <div className="board">
      <div className="board__toolbar">
        <div className="segmented" role="tablist" aria-label={t("Ansicht")}>
          <button role="tab" aria-selected={view === "kanban"} className={view === "kanban" ? "is-on" : ""} onClick={() => setView("kanban")}>
            <Icon name="auto_awesome_mosaic" size={14} /> Kanban
          </button>
          <button role="tab" aria-selected={view === "orchestrator"} className={view === "orchestrator" ? "is-on" : ""} onClick={() => setView("orchestrator")}>
            <Icon name="account_tree" size={14} /> Orchestrator
          </button>
        </div>
        <span className="muted small board__hint">
          {view === "kanban"
            ? t("Tickets zwischen Spalten oder auf einen Agenten ziehen")
            : t("Aufgaben aus dem Pool auf einen Agenten ziehen")}
        </span>
        <VoiceAssistant key={project.id} project={project} update={update} me={me} />
        <button className="btn btn--primary btn--sm" onClick={() => setEditing(newTicket(project))}>
          + Ticket
        </button>
      </div>

      <div className={`board__body ${railOpen ? "" : "board__body--closed"}`}>
        <aside className="board__side">
          {view === "kanban" ? (
            <TeamRail project={project} update={update} me={me} onDrop={assign} />
          ) : (
            <TaskPool project={project} update={update} me={me} onOpen={setEditing} />
          )}
        </aside>

        <section className="board__main">
          {view === "kanban" ? (
            <div className="kanban">
              {COLUMNS.map((c) => (
                <Column key={c.id} status={c.id} label={c.label} project={project} me={me} update={update} onOpen={setEditing} />
              ))}
            </div>
          ) : (
            <Orchestrator project={project} update={update} me={me} />
          )}
        </section>

        {railOpen ? (
          <aside className="rail">
            <div className="rail__head">
              <div className="rail__tabs" role="tablist" aria-label={t("Seitenleiste")}>
                {tabs.map((x) => (
                  <button
                    key={x.id}
                    role="tab"
                    id={`rail-tab-${x.id}`}
                    aria-selected={tab === x.id}
                    aria-controls="rail-panel"
                    className={`rail__tab ${tab === x.id ? "is-on" : ""}`}
                    onClick={() => setRail(true, x.id)}
                  >
                    <T k={x.label} />
                    <span className={`rail__count ${x.warn ? "rail__count--warn" : ""}`} data-zero={x.count === 0 || undefined}>
                      {x.count}
                    </span>
                  </button>
                ))}
              </div>
              <button className="icon-btn rail__close" onClick={() => setRail(false)} title={t("Seitenleiste ausblenden")} aria-label={t("Seitenleiste ausblenden")}>
                »
              </button>
            </div>
            <div className="rail__body" role="tabpanel" id="rail-panel" aria-labelledby={`rail-tab-${tab}`}>
              {tab === "questions" ? <Questions project={project} update={update} me={me} /> : <Feed project={project} />}
            </div>
          </aside>
        ) : (
          <div className="rail-collapsed">
            {tabs.map((x) => (
              <button key={x.id} className="rail-collapsed__btn" data-tab={x.id} onClick={() => setRail(true, x.id)} title={t(x.label)} aria-label={t(x.label)}>
                <Icon name={x.icon} size={18} />
                {x.count > 0 && <span className={`rail__count ${x.warn ? "rail__count--warn" : ""}`}>{x.count}</span>}
                <span className="rail-collapsed__label">
                  <T k={x.label} />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <TicketDialog ticket={editing} project={project} update={update} me={me} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

// ---------- Left: team (kanban view) ----------

export function StatusBadge({ agent }: { agent: Agent }) {
  const cls = { idle: "", working: "badge--ok", waiting: "badge--warn", blocked: "badge--danger" }[agent.status];
  return (
    <span className={`badge ${cls}`}>
      {agent.status === "working" && <span className="pulse" />}
      <T k={AGENT_STATUS[agent.status]} />
    </span>
  );
}

function TeamRail({ project, update, onDrop }: TabProps & { onDrop: (ticketId: string, to: Assignee) => void }) {
  const team = useTeam();
  return (
    <>
      <h3 className="board__heading">
        <T k="Agententeam" />
      </h3>
      {project.agents.map((a) => (
        <AgentCard key={a.id} agent={a} project={project} update={update} onDrop={(id) => onDrop(id, { kind: "agent", id: a.id })} />
      ))}
      <h3 className="board__heading board__heading--gap">
        <T k="Menschen" />
        <span className="muted board__heading-note">{team.filter((m) => m.online).length}/{team.length} online</span>
      </h3>
      {team.map((m) => (
        <HumanCard key={m.id} member={m} project={project} onDrop={(id) => onDrop(id, { kind: "human", id: m.name })} />
      ))}
    </>
  );
}

function AgentCard({ agent, project, update, onDrop }: { agent: Agent; project: Project; update: TabProps["update"]; onDrop: (id: string) => void }) {
  const t = useT();
  const drop = useDrop(onDrop);
  const ticket = project.tickets.find((x) => x.id === agent.ticketId);
  const open = project.questions.filter((q) => q.agentId === agent.id && !q.answer).length;

  return (
    <div className={`agent card ${drop.over ? "is-over" : ""} agent--${agent.status}`} data-agent={agent.id} {...drop.props}>
      <div className="agent__head">
        <AgentAvatar agent={agent} size={38} />
        <AgentName agent={agent} onEdit={(name, avatar) => update((p) => editAgent(p, agent.id, name, avatar))} />
      </div>
      <div className="agent__state">
        <StatusBadge agent={agent} />
        {open > 0 && (
          <span className="agent__question">
            <Icon name="add_alert" size={13} /> <T k="Rückfrage" />
          </span>
        )}
      </div>
      {ticket ? (
        <div className="agent__task">
          <span className="ticket__key">{ticket.key}</span> {ticket.title}
        </div>
      ) : (
        <div className="agent__task muted">{t("Keine Aufgabe, Ticket hierher ziehen")}</div>
      )}
      {agent.step && <div className="agent__step">{agent.step}</div>}
      {agent.files.length > 0 && (
        <ul className="agent__files">
          {agent.files.map((f) => (
            <li key={f}>{f.split("/").pop()}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HumanCard({ member, project, onDrop }: { member: TeamMember; project: Project; onDrop: (id: string) => void }) {
  const t = useT();
  const activity = useActivity();
  const drop = useDrop(onDrop);
  const mine = project.tickets.filter((x) => x.assignee?.kind === "human" && x.assignee.id === member.name && x.status !== "done");
  const ticket = project.tickets.find((x) => x.id === member.ticketId);
  const hint = member.me
    ? mine.length
      ? t(mine.length > 1 ? "{n} Tickets bei dir" : "{n} Ticket bei dir", { n: mine.length })
      : t("Ticket hierher ziehen, um es selbst zu übernehmen")
    : mine.length
      ? t(mine.length > 1 ? "{n} Tickets bei {name}" : "{n} Ticket bei {name}", { n: mine.length, name: member.name })
      : t("Ticket hierher ziehen, um es {name} zu geben", { name: member.name });
  return (
    <div
      className={`agent agent--human card ${member.online ? "" : "is-offline"} ${drop.over ? "is-over" : ""}`}
      data-member={member.name}
      {...drop.props}
    >
      <div className="agent__head">
        <PersonFace member={member} size={38} />
        <span className="agent-name__text">
          <strong>{member.name}</strong>
          <span className="agent-name__role muted">
            <T k={member.me ? "Du" : member.demo ? "Teammitglied (Demo)" : "Teammitglied"} />
          </span>
        </span>
      </div>
      <div className={`agent__step human__activity ${member.online ? "" : "is-offline"}`}>
        <span className={`human__dot ${member.online ? "is-online" : ""}`} />
        <span>{activity(member)}</span>
      </div>
      {ticket && (
        <div className="agent__task">
          <span className="ticket__key">{ticket.key}</span> {ticket.title}
        </div>
      )}
      <div className="agent__task muted small">{hint}</div>
    </div>
  );
}

// ---------- Main: kanban ----------

interface ColumnProps extends TabProps {
  status: TicketStatus;
  label: string;
  onOpen: (t: Ticket) => void;
}

function Column({ status, label, project, update, me, onOpen }: ColumnProps) {
  const t = useT();
  const drop = useDrop((id) => update((p) => moveTicket(p, id, status)));
  const tickets = project.tickets.filter((x) => x.status === status);
  return (
    <div className={`column column--${status} ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="column__head">
        <span className="column__dot" />
        <span className="column__label">
          <T k={label} />
        </span>
        <span className="column__count">{tickets.length}</span>
      </div>
      <div className="column__body">
        {tickets.map((x) => (
          <TicketCard key={x.id} ticket={x} project={project} update={update} me={me} onOpen={() => onOpen(x)} />
        ))}
        {tickets.length === 0 && <div className="column__empty">{t("Hierher ziehen")}</div>}
      </div>
    </div>
  );
}

const PRIORITY_BADGE = { hoch: "badge--danger", mittel: "badge--warn", niedrig: "" } as const;

export function AssigneeChip({ project, assignee }: { project: Project; assignee?: Assignee }) {
  const t = useT();
  const member = useMember();
  if (!assignee) return <span className="small muted">{t("Nicht zugewiesen")}</span>;
  const agent = assignee.kind === "agent" ? project.agents.find((a) => a.id === assignee.id) : undefined;
  const human = assignee.kind === "human" ? member(assignee.id) : undefined;
  const name = assigneeName(project, assignee);
  return (
    <span className="assignee" data-kind={assignee.kind}>
      {agent ? (
        <AgentAvatar agent={agent} size={20} />
      ) : human ? (
        <PersonAvatar name={human.name} seed={human.seed} size={20} />
      ) : (
        <MeAvatar name={name} size={20} />
      )}
      <span className="small">{name}</span>
    </span>
  );
}

function TicketCard({ ticket: t, project, update, me, onOpen }: TabProps & { ticket: Ticket; onOpen: () => void }) {
  const tr = useT();
  const [fixing, setFixing] = useState(false);
  const [fixText, setFixText] = useState("");
  const role = ROLES[t.role];
  const blockers = t.dependsOn
    .map((id) => project.tickets.find((x) => x.id === id))
    .filter((x): x is Ticket => !!x && x.status !== "done");
  const working = project.agents.some((a) => a.ticketId === t.id && a.status === "working");

  return (
    <div className={`ticket ${working ? "ticket--live" : ""}`} {...dragTicket(t.id)} onClick={onOpen}>
      <div className="row ticket__top">
        <span className="ticket__key" title={tr(t.createdBy === "pm" ? "Vom PM-Agenten geplant" : "Manuell angelegt")}>
          {t.key}
        </span>
        <span className="ticket__role" style={{ color: role.color }}>
          <T k={role.label} />
        </span>
      </div>
      <div className="ticket__title">{t.title || tr("Ohne Titel")}</div>
      {blockers.length > 0 && (
        <div className="ticket__dep">
          <Icon name="join" size={12} /> {tr("Wartet auf {keys}", { keys: blockers.map((b) => b.key).join(", ") })}
        </div>
      )}
      {t.report && (
        <div className="ticket__report">
          <Icon name="bug_report" size={12} /> {t.report}
        </div>
      )}
      <div className="row ticket__foot">
        <AssigneeChip project={project} assignee={t.assignee} />
        {working && <span className="pulse" title={tr("Agent arbeitet daran")} />}
        <span className={`badge badge--xs ${PRIORITY_BADGE[t.priority]}`}>
          <T k={t.priority} />
        </span>
      </div>

      {t.status === "review" && (
        <div className="ticket__review" onClick={(e) => e.stopPropagation()}>
          {!fixing ? (
            <div className="row">
              <button className="btn btn--ok btn--sm" onClick={() => update((p) => approveTicket(p, t.id, me))}>
                <Icon name="check_circle" size={14} /> <T k="Freigeben" />
              </button>
              <button className="btn btn--sm" onClick={() => setFixing(true)}>
                <T k="Korrektur" />
              </button>
            </div>
          ) : (
            <div className="ticket__fix">
              <textarea autoFocus placeholder={tr("Was soll korrigiert werden?")} value={fixText} onChange={(e) => setFixText(e.target.value)} />
              <div className="row">
                <button
                  className="btn btn--primary btn--sm"
                  disabled={!fixText.trim()}
                  onClick={() => update((p) => requestFix(p, t.id, fixText.trim(), me))}
                >
                  <T k="Zurückgeben" />
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => setFixing(false)}>
                  <T k="Abbrechen" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Right: questions (F07) ----------

function Questions({ project, update, me }: TabProps) {
  const t = useT();
  const locale = useLang() === "en" ? "en-GB" : "de-AT";
  const open = project.questions.filter((q) => !q.answer);
  const answered = project.questions.filter((q) => q.answer);
  const ticketKey = (id: string) => project.tickets.find((x) => x.id === id)?.key ?? "?";

  return (
    <>
      {open.length === 0 && <p className="muted small">{t("Keine offenen Rückfragen. Die Agenten arbeiten weiter.")}</p>}
      {open.map((q) => {
        const agent = project.agents.find((a) => a.id === q.agentId);
        return (
          <div key={q.id} className="question card">
            <div className="question__meta">
              {agent && <AgentAvatar agent={agent} size={26} />}
              <span className="small">
                <strong>{agent?.name ?? "Agent"}</strong> {t("fragt zu")} <span className="ticket__key">{ticketKey(q.ticketId)}</span>
              </span>
            </div>
            <p className="question__text">{q.text}</p>
            <div className="question__options">
              {q.options.map((o) => (
                <button key={o} className="btn btn--sm question__option" onClick={() => update((p) => answerQuestion(p, q.id, o, me))}>
                  {o}
                </button>
              ))}
            </div>
          </div>
        );
      })}

      {answered.length > 0 && (
        <details className="answered">
          <summary className="small muted">
            <T k="Beantwortet ({n})" vars={{ n: answered.length }} />
          </summary>
          {answered.map((q) => (
            <div key={q.id} className="answered__item small">
              <div className="muted">
                <b>{ticketKey(q.ticketId)}</b> {q.text}
              </div>
              <div>
                <Icon name="check_circle" size={12} className="answered__icon" /> <strong>{q.answer!.option}</strong>{" "}
                <span className="muted">
                  {t("von {name}, {time}", {
                    name: q.answer!.by,
                    time: new Date(q.answer!.at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
                  })}
                </span>
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
