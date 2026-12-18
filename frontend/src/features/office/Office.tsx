// Office view of the orchestrator: a top-down 2D pixel office where the agents work at their desks,
// carry tickets to each other and hang out in the coffee corner when idle. Desks and people are drop
// targets for tickets from the task pool.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { usePersonSeed } from "../../components/AgentAvatar";
import { CHAR_H, CHAR_W, Character, seedOf } from "../../components/sprites/Character";
import { AGENT_STATUS, COLUMNS, ROLES } from "../../lib/roles";
import type { Agent, Project, Role } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { useDrop } from "../board/dnd";
import { assignTicket } from "../board/logic";
import { FURNITURE_SIZE, Furniture, TILE, floorStyle, wallStyle } from "./furniture";
import { HUMAN, officeLayout, type Piece } from "./layout";
import { useOfficeActors, type ActorView, type Bubble } from "./useOfficeActors";
import "./office.css";

const S = 3;
const T = TILE * S;

const ROLE_COLOR = Object.fromEntries(Object.entries(ROLES).map(([r, v]) => [r, v.color])) as Record<Role, string>;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function Office({ project, update, me }: TabProps) {
  const box = useRef<HTMLDivElement>(null);
  const [containerW, setContainerW] = useState(900);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setContainerW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The plan only depends on who is in the team, not on what they do.
  const teamKey = project.agents.map((a) => `${a.id}:${a.role}`).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => officeLayout(project.agents, ROLE_COLOR), [teamKey]);
  const actors = useOfficeActors(project, layout, reduced);

  const roomW = layout.w * T;
  const roomH = layout.h * T;
  const fit = Math.min(1, (containerW - 32) / roomW);

  const assign = (ticketId: string, to: string) =>
    update((p) => assignTicket(p, ticketId, to === HUMAN ? { kind: "human", id: me } : { kind: "agent", id: to }, me));

  const agentOf = (id: string) => project.agents.find((a) => a.id === id);
  const card = selected ?? hovered;

  return (
    <div className="office" ref={box} onClick={() => setSelected(null)}>
      <div className="office__fit" style={{ width: roomW * fit, height: roomH * fit }}>
        <div
          className={`office__room ${reduced ? "is-reduced" : ""}`}
          style={{ ...floorStyle(S), width: roomW, height: roomH, transform: `scale(${fit})`, "--inv": Math.min(1.7, 1 / fit) } as CSSProperties}
        >
          <div className="office__wall" style={{ ...wallStyle(S), height: layout.wall * T }} />

          {layout.zones.map((z) => (
            <div
              key={z.key}
              className={`office__zone office__zone--${z.key}`}
              style={{ left: z.x * T, top: z.y * T, width: z.w * T, height: z.h * T, "--zone": z.color } as CSSProperties}
            >
              <span>{z.label}</span>
            </div>
          ))}

          {layout.pieces.filter((piece) => piece.kind !== "whiteboard").map((piece) => (
            <PieceView
              key={piece.key}
              piece={piece}
              agent={piece.owner ? agentOf(piece.owner) : undefined}
              onDrop={piece.owner ? (id) => assign(id, piece.owner!) : undefined}
            />
          ))}

          <Whiteboard project={project} piece={layout.whiteboard} />

          {[...actors].map(([id, v]) => (
            <Person
              key={id}
              id={id}
              view={v}
              agent={agentOf(id)}
              me={me}
              reduced={reduced}
              active={card === id}
              onHover={(on) => setHovered(on ? id : (h) => (h === id ? null : h))}
              onSelect={() => setSelected((s) => (s === id ? null : id))}
              onDrop={(t) => assign(t, id)}
            />
          ))}

          {card && actors.get(card) && <PersonCard id={card} view={actors.get(card)!} project={project} me={me} />}
        </div>
      </div>

      <div className="office__hint">
        <span>
          <i className="office__key office__key--work" /> arbeitet am Schreibtisch
        </span>
        <span>
          <i className="office__key office__key--ask">?</i> wartet auf Antwort
        </span>
        <span>
          <i className="office__key office__key--paper" /> bringt ein Ticket vorbei
        </span>
        <span>☕ frei</span>
        <span className="office__hint-tip">Ticket aus dem Pool auf einen Schreibtisch ziehen, um zuzuweisen · Person anklicken für Details</span>
      </div>
    </div>
  );
}

// ---------- Furniture ----------

function PieceView({ piece, agent, onDrop }: { piece: Piece; agent?: Agent; onDrop?: (ticketId: string) => void }) {
  const drop = useDrop(onDrop ?? (() => {}));
  const [w, h] = FURNITURE_SIZE[piece.kind];
  // chairs stay behind whoever sits on them; everything else sorts by its bottom edge
  const z = Math.round((piece.kind === "chair" ? piece.y + 0.3 : piece.y + h) * 10);
  const isDesk = piece.kind === "desk";
  return (
    <div
      className={`office__piece office__piece--${piece.kind} ${drop.over ? "is-over" : ""}`}
      style={{ left: piece.x * T, top: piece.y * T, width: w * T, height: h * T, zIndex: z }}
      {...(onDrop ? drop.props : {})}
      title={isDesk ? (piece.owner === HUMAN ? "Team-Schreibtisch" : agent ? `Schreibtisch von ${agent.name}` : undefined) : undefined}
    >
      <Furniture
        kind={piece.kind}
        scale={S}
        active={isDesk && (piece.owner === HUMAN || agent?.status === "working")}
        accent={agent ? ROLES[agent.role].color : piece.owner === HUMAN ? "#f5a524" : undefined}
      />
    </div>
  );
}

const SHORT: Record<string, string> = { backlog: "Backlog", doing: "In Arbeit", qa: "QA", review: "Freigabe", done: "Fertig" };
/** Wall kanban board, wider than the pixel whiteboard so numbers and labels stay readable. */
const BOARD_TILES = 5;

function Whiteboard({ project, piece }: { project: Project; piece: Piece }) {
  return (
    <div
      className="office__board"
      style={{ left: (piece.x - 0.4) * T, top: piece.y * T, width: BOARD_TILES * T, height: 1.3 * T }}
      title="Kanban-Stand"
    >
      <div className="office__board-surface">
        {COLUMNS.map((c) => {
          const n = project.tickets.filter((t) => t.status === c.id).length;
          return (
            <div key={c.id} className={`office__board-col office__board-col--${c.id}`}>
              <span className="office__board-label">{SHORT[c.id]}</span>
              <span className="office__board-notes" aria-hidden="true">
                {Array.from({ length: Math.min(n, 4) }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
              <b>{n}</b>
            </div>
          );
        })}
      </div>
      <span className="office__board-tray" aria-hidden="true" />
    </div>
  );
}

// ---------- People ----------

function Person(props: {
  id: string;
  view: ActorView;
  agent?: Agent;
  me: string;
  reduced: boolean;
  active: boolean;
  onHover: (on: boolean) => void;
  onSelect: () => void;
  onDrop: (ticketId: string) => void;
}) {
  const { id, view, agent, me } = props;
  const drop = useDrop(props.onDrop);
  const name = agent?.name ?? me;
  const mySeed = usePersonSeed(me);
  const seed = agent ? agent.avatar ?? seedOf(agent.id) : mySeed;
  const moving = view.pose === "walk";
  const style: CSSProperties = {
    transform: `translate(${view.x * T - (CHAR_W * S) / 2}px, ${view.y * T - CHAR_H * S}px)`,
    transitionDuration: `${props.reduced ? 0 : view.dur}ms`,
    zIndex: Math.round(view.y * 10) + 5,
    width: CHAR_W * S,
    height: CHAR_H * S,
  };
  return (
    <div
      className={`office__person ${moving ? "is-walking" : ""} ${props.active ? "is-active" : ""} ${drop.over ? "is-over" : ""} ${id === HUMAN ? "is-human" : ""}`}
      style={style}
      onMouseEnter={() => props.onHover(true)}
      onMouseLeave={() => props.onHover(false)}
      onClick={(e) => {
        e.stopPropagation();
        props.onSelect();
      }}
      {...drop.props}
    >
      <span className="office__shadow" />
      <Character seed={seed} role={agent?.role} pose={view.pose} facing={view.facing} scale={S} className="office__sprite" />
      {view.paper && (
        <span className={`office__paper office__paper--${view.facing}`}>
          {view.paper}
        </span>
      )}
      {view.bubble && !moving && <SpeechBubble bubble={view.bubble} />}
      <span className="office__name" style={{ "--role": agent ? ROLES[agent.role].color : "#1d1d1b" } as CSSProperties}>
        {name}
      </span>
    </div>
  );
}

function SpeechBubble({ bubble }: { bubble: Bubble }) {
  if (bubble.tone === "ask") return <span className="office__bubble office__bubble--ask">?</span>;
  return (
    <span className={`office__bubble office__bubble--${bubble.tone}`}>
      {bubble.key && <b>{bubble.key}</b>}
      <span>{bubble.text}</span>
    </span>
  );
}

function PersonCard({ id, view, project, me }: { id: string; view: ActorView; project: Project; me: string }) {
  const agent = project.agents.find((a) => a.id === id);
  const ticket = agent ? project.tickets.find((t) => t.id === agent.ticketId) : undefined;
  const left = view.x * T;
  const below = view.y < 5;
  const style: CSSProperties = below ? { left, top: view.y * T + 30 } : { left, top: view.y * T - CHAR_H * S - 34, transform: "translate(-50%, -100%)" };
  if (!agent) {
    const reviews = project.tickets.filter((t) => t.status === "review").length;
    const open = project.questions.filter((q) => !q.answer).length;
    return (
      <div className="office__card" style={style} onClick={(e) => e.stopPropagation()}>
        <div className="office__card-body">
        <strong>{me}</strong>
        <span className="office__card-role">Team · gibt frei</span>
        <span className="small">{open} offene Rückfrage{open === 1 ? "" : "n"} · {reviews} zur Freigabe</span>
        </div>
      </div>
    );
  }
  const asking = project.questions.find((q) => q.agentId === agent.id && !q.answer);
  return (
    <div className="office__card" style={style} onClick={(e) => e.stopPropagation()}>
        <div className="office__card-body">
      <strong>{agent.name}</strong>
      <span className="office__card-role" style={{ color: ROLES[agent.role].color }}>
        {ROLES[agent.role].label}-Agent
      </span>
      <span className={`office__card-status office__card-status--${agent.status}`}>{AGENT_STATUS[agent.status]}</span>
      {ticket ? (
        <span className="small">
          <span className="ticket__key">{ticket.key}</span> {ticket.title}
        </span>
      ) : (
        <span className="small muted">Keine Aufgabe · Ticket hierher ziehen</span>
      )}
      {agent.step && <span className="small muted">Schritt: {agent.step}</span>}
      {asking && <span className="small office__card-ask">Rückfrage: {asking.text}</span>}
      </div>
    </div>
  );
}
