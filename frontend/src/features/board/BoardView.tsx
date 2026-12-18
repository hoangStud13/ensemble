// Board: kanban of the server's tickets, the team with its live steps and the open Rückfragen (F07).
// Everything shown comes from the server state; people change it only through the useBuild() actions.
import { useState } from "react";
import { AgentAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { useBuild } from "../../lib/build";
import { COLUMNS, ROLES } from "../../lib/roles";
import type { BuildAgent, BuildDecision, BuildTask, TicketStatus } from "../../../../shared/build";
import type { TabProps } from "../../pages/WorkspacePage";
import { AgentName } from "./AgentName";
import "./board.css";
import { dragTicket, useDrop } from "./dnd";
import {
  AGENT_STATE_LABEL,
  LOCK_REASON,
  PHASE_LABEL,
  agentClass,
  agentOnTask,
  blockersOf,
  byPriority,
  openDecisionOf,
  timeOf,
  useLive,
} from "./live";
import { Orchestrator, TaskPool } from "./Orchestrator";
import { TicketDialog } from "./TicketDialog";

type View = "kanban" | "orchestrator";
const QUESTIONS_KEY = "ensemble:questions-open";

/** A ticket being edited, or "new" for the create dialog. */
type Editing = BuildTask | "new" | null;

export function BoardView(_props: TabProps) {
  const { actionError } = useBuild();
  const live = useLive();
  const [editing, setEditing] = useState<Editing>(null);
  const [view, setView] = useState<View>("kanban");
  const [questionsOpen, setQuestionsOpen] = useState(() => localStorage.getItem(QUESTIONS_KEY) !== "0");
  const openQuestions = live.decisions.filter((d) => !d.answer).length;

  const toggleQuestions = () => {
    localStorage.setItem(QUESTIONS_KEY, questionsOpen ? "0" : "1");
    setQuestionsOpen(!questionsOpen);
  };
  // Always show the server's current version of the ticket; it closes if the ticket is gone.
  const dialogTicket = editing && editing !== "new" ? (live.tasks.find((t) => t.id === editing.id) ?? null) : null;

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
          {live.locked
            ? LOCK_REASON
            : view === "kanban"
              ? "Tickets zwischen Spalten oder auf einen Agenten ziehen"
              : "Aufgaben aus dem Pool auf einen Agenten ziehen · Nachrichten laufen live über die Verbindungen"}
        </span>
        {live.phase && <span className="badge">{PHASE_LABEL[live.phase]}</span>}
        <button
          className="btn btn--primary btn--sm"
          disabled={live.locked || !live.connected}
          title={live.locked ? LOCK_REASON : undefined}
          onClick={() => setEditing("new")}
        >
          + Ticket
        </button>
        <button className={`btn btn--sm ${questionsOpen ? "" : "btn--warn-outline"}`} onClick={toggleQuestions}>
          <Icon name="add_alert" size={14} /> Rückfragen
          {openQuestions > 0 && <span className="tab__count">{openQuestions}</span>}
        </button>
      </div>

      {actionError && (
        <div className="board__error small" role="alert">
          <Icon name="add_alert" size={13} /> {actionError}
        </div>
      )}

      <div className={`board__body ${questionsOpen ? "" : "board__body--closed"}`}>
        <aside className="board__side">
          {view === "kanban" ? <TeamRail /> : <TaskPool onOpen={setEditing} />}
        </aside>

        <section className="board__main">
          {view === "kanban" ? (
            <div className="kanban">
              {COLUMNS.map((c) => (
                <Column key={c.id} status={c.id} label={c.label} onOpen={setEditing} />
              ))}
            </div>
          ) : (
            <Orchestrator {..._props} />
          )}
        </section>

        {questionsOpen ? (
          <aside className="board__side board__side--right">
            <Questions onClose={toggleQuestions} />
          </aside>
        ) : (
          <button className="questions-rail" onClick={toggleQuestions} title="Rückfragen einblenden">
            <Icon name="add_alert" size={18} />
            {openQuestions > 0 && <span className="tab__count">{openQuestions}</span>}
            <span className="questions-rail__label">Rückfragen</span>
          </button>
        )}
      </div>

      {editing === "new" && <TicketDialog ticket={null} onClose={() => setEditing(null)} />}
      {dialogTicket && <TicketDialog key={dialogTicket.id} ticket={dialogTicket} onClose={() => setEditing(null)} />}
    </div>
  );
}

// ---------- Left: team (kanban view) ----------

export function StatusBadge({ agent }: { agent: BuildAgent }) {
  const cls = { idle: "", working: "badge--ok", waiting: "badge--warn", done: "" }[agent.status];
  return (
    <span className={`badge ${cls}`}>
      {agent.status === "working" && <span className="pulse" />}
      {AGENT_STATE_LABEL[agent.status]}
    </span>
  );
}

function TeamRail() {
  const { team, tasks, decisions, phase, locked } = useLive();
  const { updateTicket } = useBuild();
  return (
    <>
      <h3 className="board__heading">Agententeam</h3>
      {team.length === 0 && <p className="muted small">Das Team wird geladen …</p>}
      {team.map((a) => (
        <AgentCard
          key={a.id}
          agent={a}
          task={tasks.find((t) => t.id === a.ticketId)}
          decision={openDecisionOf(a.id, decisions)}
          planning={phase === "planning" && a.role === "pm"}
          droppable={!locked}
          onDrop={(id) => void updateTicket(id, { agentId: a.id })}
        />
      ))}
    </>
  );
}

function AgentCard(props: {
  agent: BuildAgent;
  task?: BuildTask;
  decision?: BuildDecision;
  planning: boolean;
  droppable: boolean;
  onDrop: (ticketId: string) => void;
}) {
  const { agent, task, decision } = props;
  const drop = useDrop(props.onDrop, props.droppable);
  const step = agent.step ?? (props.planning ? "PM plant die Tickets …" : undefined);

  return (
    <div className={`agent card ${drop.over ? "is-over" : ""} ${agentClass(agent)}`} {...drop.props}>
      <div className="agent__head">
        <AgentAvatar agent={agent} size={38} />
        <AgentName agent={agent} />
      </div>
      <div className="agent__state">
        <StatusBadge agent={agent} />
      </div>
      {task ? (
        <div className="agent__task">
          <span className="ticket__key">{task.key}</span> {task.title}
        </div>
      ) : (
        <div className="agent__task muted">{props.droppable ? "Keine Aufgabe · Ticket hierher ziehen" : "Keine Aufgabe"}</div>
      )}
      {step && <div className="agent__step">{step}</div>}
      {decision && (
        <div className="agent__wait small">
          <Icon name="add_alert" size={13} /> Wartet auf Antwort: {decision.text}
        </div>
      )}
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

// ---------- Main: kanban ----------

function Column({ status, label, onOpen }: { status: TicketStatus; label: string; onOpen: (t: BuildTask) => void }) {
  const { tasks, locked } = useLive();
  const { updateTicket } = useBuild();
  const drop = useDrop((id) => {
    const t = tasks.find((x) => x.id === id);
    if (t && t.status !== status) void updateTicket(id, { status });
  }, !locked);
  const inColumn = tasks.filter((t) => t.status === status).sort(byPriority);
  return (
    <div className={`column column--${status} ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="column__head">
        <span className="column__dot" />
        <span>{label}</span>
        <span className="column__count">{inColumn.length}</span>
      </div>
      <div className="column__body">
        {inColumn.map((t) => (
          <TicketCard key={t.id} ticket={t} onOpen={() => onOpen(t)} />
        ))}
        {inColumn.length === 0 && <div className="column__empty">{locked ? "Leer" : "Hierher ziehen"}</div>}
      </div>
    </div>
  );
}

const PRIORITY_BADGE = { hoch: "badge--danger", mittel: "badge--warn", niedrig: "" } as const;

export function AssigneeChip({ agent }: { agent?: BuildAgent }) {
  if (!agent) return <span className="small muted">Nicht zugewiesen</span>;
  return (
    <span className="assignee">
      <AgentAvatar agent={agent} size={20} />
      <span className="small">{agent.name}</span>
    </span>
  );
}

function TicketCard({ ticket: t, onOpen }: { ticket: BuildTask; onOpen: () => void }) {
  const { team, tasks, locked } = useLive();
  const role = ROLES[t.role];
  const blockers = blockersOf(t, tasks);
  const busy = agentOnTask(t, team);
  const live = busy?.status === "working";
  const owner = team.find((a) => a.id === t.agentId);

  return (
    <div className={`ticket ${live ? "ticket--live" : ""}`} {...dragTicket(t.id, !locked)} onClick={onOpen}>
      <div className="row ticket__top">
        <span className="ticket__key">{t.key}</span>
        <span className="ticket__role" style={{ color: role.color }}>
          {role.label}
        </span>
        <span className={`badge badge--xs ${PRIORITY_BADGE[t.priority]}`}>{t.priority}</span>
      </div>
      <div className="ticket__title">{t.title || "Ohne Titel"}</div>
      {busy && (
        <div className={`ticket__live small ${busy.status === "waiting" ? "ticket__live--wait" : ""}`}>
          {busy.status === "working" && <span className="pulse" />}
          <span>
            <strong>{busy.name}</strong>: {busy.status === "waiting" ? "wartet auf Antwort" : (busy.step ?? "arbeitet")}
          </span>
        </div>
      )}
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
        <AssigneeChip agent={owner} />
        <span className="ticket__origin" title={t.createdBy === "pm" ? "Vom PM-Agenten geplant" : "Manuell angelegt"}>
          {t.createdBy === "pm" ? "PM" : "manuell"}
          {t.iteration > 1 ? ` · Runde ${t.iteration}` : ""}
        </span>
      </div>
    </div>
  );
}

// ---------- Right: questions (F07) ----------

function Questions({ onClose }: { onClose: () => void }) {
  const { decisions, tasks, team } = useLive();
  const { answerDecision, busy } = useBuild();
  const open = decisions.filter((d) => !d.answer);
  const answered = decisions.filter((d) => d.answer);
  const ticketKey = (id?: string) => (id ? tasks.find((t) => t.id === id)?.key : undefined);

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
      {open.length === 0 && (
        <p className="muted small">
          {decisions.length === 0 ? "Noch keine Rückfragen. Die Agenten melden sich, wenn sie eine Entscheidung brauchen." : "Keine offenen Rückfragen. Die Agenten arbeiten weiter."}
        </p>
      )}
      {open.map((d) => {
        const agent = team.find((a) => a.id === d.agentId);
        const key = ticketKey(d.ticketId);
        return (
          <div key={d.id} className="question card question--open">
            <div className="question__meta">
              {agent && <AgentAvatar agent={agent} size={26} />}
              <span className="small">
                <strong>{agent?.name ?? "Agent"}</strong> fragt{key && <> zu <span className="ticket__key">{key}</span></>}
              </span>
            </div>
            <p className="question__text">{d.text}</p>
            <div className="question__options">
              {d.options.map((o) => (
                <button key={o} className="btn btn--sm question__option" disabled={busy} onClick={() => void answerDecision(d.id, o)}>
                  {o}
                </button>
              ))}
            </div>
            <p className="question__note small muted">Die erste Antwort gilt für alle und geht ins Second Brain.</p>
          </div>
        );
      })}

      {answered.length > 0 && (
        <details className="answered" open={open.length === 0}>
          <summary className="small muted">Beantwortet ({answered.length})</summary>
          {answered.map((d) => (
            <div key={d.id} className="answered__item small">
              <div className="muted">
                {ticketKey(d.ticketId) ? `${ticketKey(d.ticketId)} · ` : ""}
                {d.text}
              </div>
              <div>
                <Icon name="check_circle" size={12} className="answered__icon" /> <strong>{d.answer!.option}</strong>{" "}
                <span className="muted">
                  von {d.answer!.by}, {timeOf(d.answer!.at)}
                </span>
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
