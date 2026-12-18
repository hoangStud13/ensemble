// Board: kanban of the server's tickets, the team with its live steps, and a right rail with the open
// Rückfragen (F07) and the communication between agents. Everything shown comes from the server state;
// people change it only through the useBuild() actions.
import { useEffect, useState } from "react";
import { AgentAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useT } from "../../lib/i18n";
import { COLUMNS, ROLES } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import type { BuildAgent, BuildDecision, BuildTask, TicketStatus } from "../../../../shared/build";
import type { TabProps } from "../../pages/WorkspacePage";
import { VoiceAssistant } from "../voice/VoiceAssistant";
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
import { Feed, Orchestrator, TaskPool, commMessages } from "./Orchestrator";
import { PersonFace, useActivity } from "./People";
import { TicketDialog } from "./TicketDialog";

type View = "kanban" | "orchestrator";
type RailTab = "questions" | "comm";
const RAIL_OPEN_KEY = "ensemble:questions-open";
const RAIL_TAB_KEY = "ensemble:rail-tab";

/** A ticket being edited, or "new" for the create dialog. */
type Editing = BuildTask | "new" | null;

export function BoardView(props: TabProps) {
  const { project, me } = props;
  const t = useT();
  const { actionError } = useBuild();
  const live = useLive();
  const [editing, setEditing] = useState<Editing>(null);
  const [view, setView] = useState<View>("kanban");
  const [railOpen, setRailOpen] = useState(() => localStorage.getItem(RAIL_OPEN_KEY) !== "0");
  const [tab, setTab] = useState<RailTab>(() => (localStorage.getItem(RAIL_TAB_KEY) === "comm" ? "comm" : "questions"));
  const openQuestions = live.decisions.filter((d) => !d.answer).length;

  // messages that arrived while the communication tab was not visible
  const messages = commMessages(live.events);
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

  const tabs: { id: RailTab; label: string; icon: "add_alert" | "comment_bank"; count: number; warn: boolean }[] = [
    { id: "questions", label: "Rückfragen", icon: "add_alert", count: openQuestions, warn: true },
    { id: "comm", label: "Kommunikation", icon: "comment_bank", count: unseen, warn: false },
  ];

  // Always show the server's current version of the ticket; it closes if the ticket is gone.
  const dialogTicket = editing && editing !== "new" ? (live.tasks.find((x) => x.id === editing.id) ?? null) : null;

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
          {live.locked
            ? t(LOCK_REASON)
            : view === "kanban"
              ? t("Tickets zwischen Spalten oder auf einen Agenten ziehen")
              : t("Aufgaben aus dem Pool auf einen Agenten ziehen")}
        </span>
        {live.phase && (
          <span className="badge">
            <T k={PHASE_LABEL[live.phase]} />
          </span>
        )}
        <VoiceAssistant key={project.id} project={project} me={me} />
        <button
          className="btn btn--primary btn--sm"
          disabled={live.locked || !live.connected}
          title={live.locked ? t(LOCK_REASON) : undefined}
          onClick={() => setEditing("new")}
        >
          + Ticket
        </button>
      </div>

      {actionError && (
        <div className="board__error small" role="alert">
          <Icon name="add_alert" size={13} /> {actionError}
        </div>
      )}

      <div className={`board__body ${railOpen ? "" : "board__body--closed"}`}>
        <aside className="board__side">{view === "kanban" ? <TeamRail /> : <TaskPool onOpen={setEditing} />}</aside>

        <section className="board__main">
          {view === "kanban" ? (
            <div className="kanban">
              {COLUMNS.map((c) => (
                <Column key={c.id} status={c.id} label={c.label} onOpen={setEditing} />
              ))}
            </div>
          ) : (
            <Orchestrator {...props} />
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
              {tab === "questions" ? <Questions /> : <Feed />}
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
      <T k={AGENT_STATE_LABEL[agent.status]} />
    </span>
  );
}

function TeamRail() {
  const { team, tasks, decisions, phase, locked } = useLive();
  const { updateTicket } = useBuild();
  const t = useT();
  const people = useTeam();
  return (
    <>
      <h3 className="board__heading">
        <T k="Agententeam" />
      </h3>
      {team.length === 0 && <p className="muted small">{t("Das Team wird geladen …")}</p>}
      {team.map((a) => (
        <AgentCard
          key={a.id}
          agent={a}
          task={tasks.find((x) => x.id === a.ticketId)}
          decision={openDecisionOf(a.id, decisions)}
          planning={phase === "planning" && a.role === "pm"}
          droppable={!locked}
          onDrop={(id) => void updateTicket(id, { agentId: a.id })}
        />
      ))}
      {people.length > 0 && (
        <>
          <h3 className="board__heading board__heading--gap">
            <T k="Menschen" />
            <span className="muted board__heading-note">
              {people.filter((m) => m.online).length}/{people.length} online
            </span>
          </h3>
          {people.map((m) => (
            <HumanCard key={m.id} member={m} />
          ))}
        </>
      )}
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
  const t = useT();
  const drop = useDrop(props.onDrop, props.droppable);
  const step = agent.step ?? (props.planning ? t("PM plant die Tickets …") : undefined);

  return (
    <div className={`agent card ${drop.over ? "is-over" : ""} ${agentClass(agent)}`} data-agent={agent.id} {...drop.props}>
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
        <div className="agent__task muted">{t(props.droppable ? "Keine Aufgabe, Ticket hierher ziehen" : "Keine Aufgabe")}</div>
      )}
      {step && <div className="agent__step">{step}</div>}
      {decision && (
        <div className="agent__wait small">
          <Icon name="add_alert" size={13} /> {t("Wartet auf Antwort: {text}", { text: decision.text })}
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

/** A person of the project: shown with presence and activity. Tickets go to agents only, so no drop target. */
function HumanCard({ member }: { member: TeamMember }) {
  const activity = useActivity();
  const { tasks } = useLive();
  const ticket = tasks.find((x) => x.id === member.ticketId);
  return (
    <div className={`agent agent--human card ${member.online ? "" : "is-offline"}`} data-member={member.name}>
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
    </div>
  );
}

// ---------- Main: kanban ----------

function Column({ status, label, onOpen }: { status: TicketStatus; label: string; onOpen: (t: BuildTask) => void }) {
  const t = useT();
  const { tasks, locked } = useLive();
  const { updateTicket } = useBuild();
  const drop = useDrop((id) => {
    const x = tasks.find((y) => y.id === id);
    if (x && x.status !== status) void updateTicket(id, { status });
  }, !locked);
  const inColumn = tasks.filter((x) => x.status === status).sort(byPriority);
  return (
    <div className={`column column--${status} ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <div className="column__head">
        <span className="column__dot" />
        <span className="column__label">
          <T k={label} />
        </span>
        <span className="column__count">{inColumn.length}</span>
      </div>
      <div className="column__body">
        {inColumn.map((x) => (
          <TicketCard key={x.id} ticket={x} onOpen={() => onOpen(x)} />
        ))}
        {inColumn.length === 0 && <div className="column__empty">{t(locked ? "Leer" : "Hierher ziehen")}</div>}
      </div>
    </div>
  );
}

const PRIORITY_BADGE = { hoch: "badge--danger", mittel: "badge--warn", niedrig: "" } as const;

export function AssigneeChip({ agent }: { agent?: BuildAgent }) {
  const t = useT();
  if (!agent) return <span className="small muted">{t("Nicht zugewiesen")}</span>;
  return (
    <span className="assignee" data-kind="agent">
      <AgentAvatar agent={agent} size={20} />
      <span className="small">{agent.name}</span>
    </span>
  );
}

function TicketCard({ ticket: x, onOpen }: { ticket: BuildTask; onOpen: () => void }) {
  const t = useT();
  const { team, tasks, locked } = useLive();
  const role = ROLES[x.role];
  const blockers = blockersOf(x, tasks);
  const busy = agentOnTask(x, team);
  const working = busy?.status === "working";
  const owner = team.find((a) => a.id === x.agentId);

  return (
    <div className={`ticket ${working ? "ticket--live" : ""}`} {...dragTicket(x.id, !locked)} onClick={onOpen}>
      <div className="row ticket__top">
        <span className="ticket__key" title={t(x.createdBy === "pm" ? "Vom PM-Agenten geplant" : "Manuell angelegt")}>
          {x.key}
        </span>
        <span className="ticket__role" style={{ color: role.color }}>
          <T k={role.label} />
        </span>
        {x.iteration > 1 && <span className="ticket__key">{t("Runde {n}", { n: x.iteration })}</span>}
      </div>
      <div className="ticket__title">{x.title || t("Ohne Titel")}</div>
      {busy && (
        <div className={`ticket__live small ${busy.status === "waiting" ? "ticket__live--wait" : ""}`}>
          {busy.status === "working" && <span className="pulse" />}
          <span>
            <strong>{busy.name}</strong>: {busy.status === "waiting" ? t("wartet auf Antwort") : (busy.step ?? t("arbeitet"))}
          </span>
        </div>
      )}
      {blockers.length > 0 && (
        <div className="ticket__dep">
          <Icon name="join" size={12} /> {t("Wartet auf {keys}", { keys: blockers.map((b) => b.key).join(", ") })}
        </div>
      )}
      {x.report && (
        <div className="ticket__report">
          <b>{t("QA-Bericht")}</b>
          {x.report}
        </div>
      )}
      <div className="row ticket__foot">
        <AssigneeChip agent={owner} />
        <span className={`badge badge--xs ${PRIORITY_BADGE[x.priority]}`}>
          <T k={x.priority} />
        </span>
      </div>
    </div>
  );
}

// ---------- Right rail: questions (F07) ----------

function Questions() {
  const t = useT();
  const { decisions, tasks, team } = useLive();
  const { answerDecision, busy } = useBuild();
  const open = decisions.filter((d) => !d.answer);
  const answered = decisions.filter((d) => d.answer);
  const ticketKey = (id?: string) => (id ? tasks.find((x) => x.id === id)?.key : undefined);

  return (
    <>
      {open.length === 0 && (
        <p className="muted small">
          {t(
            decisions.length === 0
              ? "Noch keine Rückfragen. Die Agenten melden sich, wenn sie eine Entscheidung brauchen."
              : "Keine offenen Rückfragen. Die Agenten arbeiten weiter.",
          )}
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
                <strong>{agent?.name ?? "Agent"}</strong> {key ? <>{t("fragt zu")} <span className="ticket__key">{key}</span></> : t("fragt")}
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
            <p className="question__note small muted">{t("Die erste Antwort gilt für alle und geht ins Second Brain.")}</p>
          </div>
        );
      })}

      {answered.length > 0 && (
        <details className="answered" open={open.length === 0}>
          <summary className="small muted">
            <T k="Beantwortet ({n})" vars={{ n: answered.length }} />
          </summary>
          {answered.map((d) => (
            <div key={d.id} className="answered__item small">
              <div className="muted">
                {ticketKey(d.ticketId) && <b>{ticketKey(d.ticketId)}</b>} {d.text}
              </div>
              <div>
                <Icon name="check_circle" size={12} className="answered__icon" /> <strong>{d.answer!.option}</strong>{" "}
                <span className="muted">{t("von {name}, {time}", { name: d.answer!.by, time: timeOf(d.answer!.at) })}</span>
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
