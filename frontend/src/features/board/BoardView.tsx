import { useState } from "react";
import { AgentAvatar, MeAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { AGENT_STATUS, COLUMNS, ROLES } from "../../lib/roles";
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
import { Orchestrator, TaskPool } from "./Orchestrator";
import { TicketDialog } from "./TicketDialog";
import { useLiveAgents } from "./useLiveAgents";
import { VoiceAssistant } from "../voice/VoiceAssistant";

type View = "kanban" | "orchestrator";
const QUESTIONS_KEY = "ensemble:questions-open";

export function BoardView({ project, update, me }: TabProps) {
  useLiveAgents(update);
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [view, setView] = useState<View>("kanban");
  const [questionsOpen, setQuestionsOpen] = useState(() => localStorage.getItem(QUESTIONS_KEY) !== "0");
  const openQuestions = project.questions.filter((q) => !q.answer).length;

  const toggleQuestions = () => {
    localStorage.setItem(QUESTIONS_KEY, questionsOpen ? "0" : "1");
    setQuestionsOpen(!questionsOpen);
  };
  const assign = (ticketId: string, to: Assignee) => update((p) => assignTicket(p, ticketId, to, me));

  return (
    <div className="board">
      <div className="board__toolbar">
        <div className="segmented">
          <button className={view === "kanban" ? "is-on" : ""} onClick={() => setView("kanban")}>
            <Icon name="auto_awesome_mosaic" size={14} /> Kanban
          </button>
          <button className={view === "orchestrator" ? "is-on" : ""} onClick={() => setView("orchestrator")}>
            <Icon name="account_tree" size={14} /> Orchestrator
          </button>
        </div>
        <span className="muted small board__hint">
          {view === "kanban"
            ? "Tickets zwischen Spalten oder auf einen Agenten ziehen"
            : "Aufgaben aus dem Pool auf einen Agenten ziehen · Nachrichten laufen live über die Verbindungen"}
        </span>
        <VoiceAssistant key={project.id} project={project} update={update} me={me} />
        <button className="btn btn--primary btn--sm" onClick={() => setEditing(newTicket(project))}>
          + Ticket
        </button>
        <button className={`btn btn--sm ${questionsOpen ? "" : "btn--warn-outline"}`} onClick={toggleQuestions}>
          <Icon name="add_alert" size={14} /> Rückfragen
          {openQuestions > 0 && <span className="tab__count">{openQuestions}</span>}
        </button>
      </div>

      <div className={`board__body ${questionsOpen ? "" : "board__body--closed"}`}>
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

        {questionsOpen ? (
          <aside className="board__side board__side--right">
            <Questions project={project} update={update} me={me} onClose={toggleQuestions} />
          </aside>
        ) : (
          <button className="questions-rail" onClick={toggleQuestions} title="Rückfragen einblenden">
            <Icon name="add_alert" size={18} />
            {openQuestions > 0 && <span className="tab__count">{openQuestions}</span>}
            <span className="questions-rail__label">Rückfragen</span>
          </button>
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
      {AGENT_STATUS[agent.status]}
    </span>
  );
}

function TeamRail({ project, update, me, onDrop }: TabProps & { onDrop: (ticketId: string, to: Assignee) => void }) {
  return (
    <>
      <h3 className="board__heading">Agententeam</h3>
      {project.agents.map((a) => (
        <AgentCard key={a.id} agent={a} project={project} update={update} onDrop={(id) => onDrop(id, { kind: "agent", id: a.id })} />
      ))}
      <HumanCard project={project} me={me} onDrop={(id) => onDrop(id, { kind: "human", id: me })} />
    </>
  );
}

function AgentCard({ agent, project, update, onDrop }: { agent: Agent; project: Project; update: TabProps["update"]; onDrop: (id: string) => void }) {
  const drop = useDrop(onDrop);
  const ticket = project.tickets.find((t) => t.id === agent.ticketId);
  const open = project.questions.filter((q) => q.agentId === agent.id && !q.answer).length;

  return (
    <div className={`agent card ${drop.over ? "is-over" : ""} agent--${agent.status}`} {...drop.props}>
      <div className="agent__head">
        <AgentAvatar agent={agent} size={38} />
        <AgentName
          agent={agent}
          onEdit={(name, avatar) => update((p) => editAgent(p, agent.id, name, avatar))}
        />
      </div>
      <div className="agent__state">
        <StatusBadge agent={agent} />
        {open > 0 && (
          <span className="agent__question">
            <Icon name="add_alert" size={13} /> Rückfrage
          </span>
        )}
      </div>
      {ticket ? (
        <div className="agent__task">
          <span className="ticket__key">{ticket.key}</span> {ticket.title}
        </div>
      ) : (
        <div className="agent__task muted">Keine Aufgabe · Ticket hierher ziehen</div>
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

function HumanCard({ project, me, onDrop }: { project: Project; me: string; onDrop: (id: string) => void }) {
  const drop = useDrop(onDrop);
  const mine = project.tickets.filter((t) => t.assignee?.kind === "human" && t.assignee.id === me && t.status !== "done");
  return (
    <div className={`agent agent--human card ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="agent__head">
        <MeAvatar name={me} size={38} />
        <span className="agent-name__text">
          <strong>Du</strong>
          <span className="agent-name__role muted">{me}</span>
        </span>
      </div>
      <div className="agent__task muted">
        {mine.length ? `${mine.length} Ticket${mine.length > 1 ? "s" : ""} bei dir` : "Ticket hierher ziehen, um es selbst zu übernehmen"}
      </div>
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
  const drop = useDrop((id) => update((p) => moveTicket(p, id, status)));
  const tickets = project.tickets.filter((t) => t.status === status);
  return (
    <div className={`column column--${status} ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="column__head">
        <span className="column__dot" />
        <span>{label}</span>
        <span className="column__count">{tickets.length}</span>
      </div>
      <div className="column__body">
        {tickets.map((t) => (
          <TicketCard key={t.id} ticket={t} project={project} update={update} me={me} onOpen={() => onOpen(t)} />
        ))}
        {tickets.length === 0 && <div className="column__empty">Hierher ziehen</div>}
      </div>
    </div>
  );
}

const PRIORITY_BADGE = { hoch: "badge--danger", mittel: "badge--warn", niedrig: "" } as const;

export function AssigneeChip({ project, assignee }: { project: Project; assignee?: Assignee }) {
  if (!assignee) return <span className="small muted">Nicht zugewiesen</span>;
  const agent = assignee.kind === "agent" ? project.agents.find((a) => a.id === assignee.id) : undefined;
  const name = assigneeName(project, assignee);
  return (
    <span className="assignee">
      {agent ? <AgentAvatar agent={agent} size={20} /> : <MeAvatar name={name} size={20} />}
      <span className="small">{name}</span>
    </span>
  );
}

function TicketCard({ ticket: t, project, update, me, onOpen }: TabProps & { ticket: Ticket; onOpen: () => void }) {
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
        <span className="ticket__key">{t.key}</span>
        <span className="ticket__role" style={{ color: role.color }}>
          {role.label}
        </span>
        <span className={`badge badge--xs ${PRIORITY_BADGE[t.priority]}`}>{t.priority}</span>
      </div>
      <div className="ticket__title">{t.title || "Ohne Titel"}</div>
      {blockers.length > 0 && (
        <div className="ticket__dep">
          <Icon name="join" size={12} /> Wartet auf {blockers.map((b) => b.key).join(", ")}
        </div>
      )}
      {t.report && (
        <div className="ticket__report">
          <Icon name="bug_report" size={12} /> {t.report}
        </div>
      )}
      <div className="row ticket__foot">
        <AssigneeChip project={project} assignee={t.assignee} />
        {working && <span className="pulse" title="Agent arbeitet daran" />}
        <span className="ticket__origin" title={t.createdBy === "pm" ? "Vom PM-Agenten geplant" : "Manuell angelegt"}>
          {t.createdBy === "pm" ? "PM" : "manuell"}
        </span>
      </div>

      {t.status === "review" && (
        <div className="ticket__review" onClick={(e) => e.stopPropagation()}>
          {!fixing ? (
            <div className="row">
              <button className="btn btn--ok btn--sm" onClick={() => update((p) => approveTicket(p, t.id, me))}>
                <Icon name="check_circle" size={14} /> Freigeben
              </button>
              <button className="btn btn--sm" onClick={() => setFixing(true)}>
                Korrektur
              </button>
            </div>
          ) : (
            <div className="ticket__fix">
              <textarea autoFocus placeholder="Was soll korrigiert werden?" value={fixText} onChange={(e) => setFixText(e.target.value)} />
              <div className="row">
                <button
                  className="btn btn--primary btn--sm"
                  disabled={!fixText.trim()}
                  onClick={() => update((p) => requestFix(p, t.id, fixText.trim(), me))}
                >
                  Zurückgeben
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => setFixing(false)}>
                  Abbrechen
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

function Questions({ project, update, me, onClose }: TabProps & { onClose: () => void }) {
  const open = project.questions.filter((q) => !q.answer);
  const answered = project.questions.filter((q) => q.answer);
  const ticketKey = (id: string) => project.tickets.find((t) => t.id === id)?.key ?? "?";

  return (
    <>
      <div className="questions__head">
        <h3 className="board__heading">
          Rückfragen {open.length > 0 && <span className="tab__count">{open.length}</span>}
        </h3>
        <button className="icon-btn" onClick={onClose} title="Rückfragen ausblenden">
          »
        </button>
      </div>
      {open.length === 0 && <p className="muted small">Keine offenen Rückfragen. Die Agenten arbeiten weiter.</p>}
      {open.map((q) => {
        const agent = project.agents.find((a) => a.id === q.agentId);
        return (
          <div key={q.id} className="question card">
            <div className="question__meta">
              {agent && <AgentAvatar agent={agent} size={26} />}
              <span className="small">
                <strong>{agent?.name ?? "Agent"}</strong> fragt zu <span className="ticket__key">{ticketKey(q.ticketId)}</span>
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
          <summary className="small muted">Beantwortet ({answered.length})</summary>
          {answered.map((q) => (
            <div key={q.id} className="answered__item small">
              <div className="muted">
                {ticketKey(q.ticketId)} · {q.text}
              </div>
              <div>
                <Icon name="check_circle" size={12} className="answered__icon" /> <strong>{q.answer!.option}</strong>{" "}
                <span className="muted">
                  von {q.answer!.by}, {new Date(q.answer!.at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
