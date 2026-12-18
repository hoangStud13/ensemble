import { useState, type DragEvent } from "react";
import { Icon } from "../../components/Icon";
import { AGENT_STATUS, COLUMNS, ROLES } from "../../lib/roles";
import type { Agent, Assignee, Project, Ticket, TicketStatus } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import "./board.css";
import { answerQuestion, approveTicket, assignTicket, assigneeName, initials, moveTicket, newTicket, requestFix } from "./logic";
import { Orchestrator } from "./Orchestrator";
import { TicketDialog } from "./TicketDialog";
import { useLiveAgents } from "./useLiveAgents";

const DRAG_TYPE = "text/plain";

/** Shared drop-target behaviour: highlight while dragging over, call onDrop with the ticket id. */
function useDrop(onDrop: (ticketId: string) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        // ignore leaving into a child element
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (id) onDrop(id);
      },
    },
  };
}

export function BoardView({ project, update, me }: TabProps) {
  useLiveAgents(update);
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [view, setView] = useState<"kanban" | "orchestrator">("kanban");

  const assign = (ticketId: string, to: Assignee) => update((p) => assignTicket(p, ticketId, to, me));

  return (
    <div className="board">
      <aside className="board__side">
        <h3 className="board__heading">Agententeam</h3>
        {project.agents.map((a) => (
          <AgentCard key={a.id} agent={a} project={project} onDrop={(id) => assign(id, { kind: "agent", id: a.id })} />
        ))}
        <HumanCard project={project} me={me} onDrop={(id) => assign(id, { kind: "human", id: me })} />
      </aside>

      <section className="board__main">
        <div className="board__toolbar">
          <div className="segmented">
            <button className={view === "kanban" ? "is-on" : ""} onClick={() => setView("kanban")}>
              <Icon name="auto_awesome_mosaic" size={14} /> Kanban
            </button>
            <button className={view === "orchestrator" ? "is-on" : ""} onClick={() => setView("orchestrator")}>
              <Icon name="account_tree" size={14} /> Orchestrator
            </button>
          </div>
          <span className="muted small">
            {view === "kanban"
              ? "Tickets per Drag-and-drop verschieben oder auf Agenten ziehen"
              : "Wer delegiert, übergibt und fragt gerade wen"}
          </span>
          <button className="btn btn--primary btn--sm" onClick={() => setEditing(newTicket(project))}>
            + Ticket
          </button>
        </div>
        {view === "orchestrator" ? (
          <Orchestrator project={project} me={me} />
        ) : (
        <div className="kanban">
          {COLUMNS.map((c) => (
            <Column
              key={c.id}
              status={c.id}
              label={c.label}
              project={project}
              me={me}
              update={update}
              onOpen={setEditing}
            />
          ))}
        </div>
        )}
      </section>

      <aside className="board__side board__side--right">
        <Questions project={project} update={update} me={me} />
      </aside>

      {editing && (
        <TicketDialog
          ticket={editing}
          project={project}
          update={update}
          me={me}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

// ---------- Left: agents ----------

export function StatusBadge({ agent }: { agent: Agent }) {
  const cls = { idle: "", working: "badge--ok", waiting: "badge--warn", blocked: "badge--danger" }[agent.status];
  return (
    <span className={`badge ${cls}`}>
      {agent.status === "working" && <span className="pulse" />}
      {AGENT_STATUS[agent.status]}
    </span>
  );
}

function AgentCard({ agent, project, onDrop }: { agent: Agent; project: Project; onDrop: (id: string) => void }) {
  const drop = useDrop(onDrop);
  const role = ROLES[agent.role];
  const ticket = project.tickets.find((t) => t.id === agent.ticketId);
  const open = project.questions.filter((q) => q.agentId === agent.id && !q.answer).length;

  return (
    <div className={`agent card ${drop.over ? "is-over" : ""} agent--${agent.status}`} {...drop.props}>
      <div className="row">
        <span className="role-dot" style={{ background: role.color }}>
          <Icon name={role.icon} size={14} />
        </span>
        <strong className="agent__name">{agent.name}</strong>
        <StatusBadge agent={agent} />
      </div>
      {ticket ? (
        <div className="agent__task">
          <span className="ticket__key">{ticket.key}</span> {ticket.title}
        </div>
      ) : (
        <div className="agent__task muted">Keine Aufgabe</div>
      )}
      {agent.step && <div className="agent__step">{agent.step}</div>}
      {agent.files.length > 0 && (
        <ul className="agent__files">
          {agent.files.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      {open > 0 && (
        <div className="agent__question">
          <Icon name="add_alert" size={14} /> {open} offene Rückfrage{open > 1 ? "n" : ""}
        </div>
      )}
    </div>
  );
}

function HumanCard({ project, me, onDrop }: { project: Project; me: string; onDrop: (id: string) => void }) {
  const drop = useDrop(onDrop);
  const mine = project.tickets.filter((t) => t.assignee?.kind === "human" && t.assignee.id === me && t.status !== "done");
  return (
    <div className={`agent agent--human card ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="row">
        <span className="avatar avatar--self">{initials(me)}</span>
        <strong className="agent__name">Du</strong>
        <span className="muted small">{me}</span>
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
    <div className={`column ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="column__head">
        <span>{label}</span>
        <span className="column__count">{tickets.length}</span>
      </div>
      <div className="column__body">
        {tickets.map((t) => (
          <TicketCard key={t.id} ticket={t} project={project} update={update} me={me} onOpen={() => onOpen(t)} />
        ))}
        {tickets.length === 0 && <div className="column__empty">Leer</div>}
      </div>
    </div>
  );
}

const PRIORITY_BADGE = { hoch: "badge--danger", mittel: "badge--warn", niedrig: "" } as const;

function TicketCard({ ticket: t, project, update, me, onOpen }: TabProps & { ticket: Ticket; onOpen: () => void }) {
  const [fixing, setFixing] = useState(false);
  const [fixText, setFixText] = useState("");
  const role = ROLES[t.role];
  const who = assigneeName(project, t.assignee);
  const blockers = t.dependsOn
    .map((id) => project.tickets.find((x) => x.id === id))
    .filter((x): x is Ticket => !!x && x.status !== "done");
  const working = project.agents.some((a) => a.ticketId === t.id && a.status === "working");

  return (
    <div
      className={`ticket ${working ? "ticket--live" : ""}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, t.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={onOpen}
    >
      <div className="row ticket__top">
        <span className="role-dot role-dot--sm" style={{ background: role.color }} title={role.label}>
          <Icon name={role.icon} size={12} />
        </span>
        <span className="ticket__key">{t.key}</span>
        <span className={`badge ${PRIORITY_BADGE[t.priority]}`}>{t.priority}</span>
        <span className="ticket__origin" title={t.createdBy === "pm" ? "Vom PM-Agenten geplant" : "Manuell angelegt"}>
          {t.createdBy === "pm" ? "von PM" : "manuell"}
        </span>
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
        {t.assignee ? (
          <>
            <span
              className="avatar avatar--xs"
              style={{ background: t.assignee.kind === "agent" ? ROLES[agentRole(project, t.assignee.id)].color : "var(--accent)" }}
            >
              {t.assignee.kind === "agent" ? <Icon name={ROLES[agentRole(project, t.assignee.id)].icon} size={11} /> : initials(who)}
            </span>
            <span className="small">{who}</span>
          </>
        ) : (
          <span className="small muted">Nicht zugewiesen</span>
        )}
      </div>

      {t.status === "review" && (
        <div className="ticket__review" onClick={(e) => e.stopPropagation()}>
          {!fixing ? (
            <div className="row">
              <button className="btn btn--ok btn--sm" onClick={() => update((p) => approveTicket(p, t.id, me))}>
                <Icon name="check_circle" size={14} /> Freigeben
              </button>
              <button className="btn btn--sm" onClick={() => setFixing(true)}>
                Korrektur anfordern
              </button>
            </div>
          ) : (
            <div className="ticket__fix">
              <textarea
                autoFocus
                placeholder="Was soll korrigiert werden?"
                value={fixText}
                onChange={(e) => setFixText(e.target.value)}
              />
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

function agentRole(p: Project, agentId: string) {
  return p.agents.find((x) => x.id === agentId)?.role ?? "pm";
}

// ---------- Right: questions (F07) ----------

function Questions({ project, update, me }: TabProps) {
  const open = project.questions.filter((q) => !q.answer);
  const answered = project.questions.filter((q) => q.answer);
  const agentName = (id: string) => project.agents.find((a) => a.id === id)?.name ?? "Agent";
  const ticketKey = (id: string) => project.tickets.find((t) => t.id === id)?.key ?? "?";

  return (
    <>
      <h3 className="board__heading">
        Rückfragen {open.length > 0 && <span className="tab__count">{open.length}</span>}
      </h3>
      {open.length === 0 && <p className="muted small">Keine offenen Rückfragen. Die Agenten arbeiten weiter.</p>}
      {open.map((q) => (
        <div key={q.id} className="question card">
          <div className="question__meta small muted">
            {agentName(q.agentId)} · <span className="ticket__key">{ticketKey(q.ticketId)}</span>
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
      ))}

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
