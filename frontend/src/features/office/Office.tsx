// Office view of the orchestrator: a top-down 2D pixel office where the agents work at their desks,
// carry tickets to each other and hang out in the coffee corner when idle. The humans of the team sit at
// the Team desks and walk over to agents when they answer or approve. Desks and people are drop targets
// for tickets from the task pool; clicking a person opens a card with the actions for their state.
// The scene can be zoomed (Ctrl/⌘ + wheel, pinch, +/−) and panned (drag, wheel).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AgentAvatar, PersonAvatar } from "../../components/AgentAvatar";
import { CHAR_H, CHAR_W, Character, seedOf } from "../../components/sprites/Character";
import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { AGENT_STATUS, COLUMNS, PRIORITIES, ROLES } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import { useTheme } from "../../lib/theme";
import type { Agent, Project, Question, Role, Ticket } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { useDrop } from "../board/dnd";
import { answerQuestion, approveTicket, assignTicket, moveTicket, requestFix } from "../board/logic";
import { TicketDialog } from "../board/TicketDialog";
import { FURNITURE_SIZE, Furniture, TILE, floorStyle, wallStyle } from "./furniture";
import { HUMAN, colleagueActor, officeLayout, type Piece } from "./layout";
import { useOfficeActors, type ActorView, type Bubble, type HumanActor, type Poke } from "./useOfficeActors";
import "./office.css";

const S = 3;
const T_PX = TILE * S;
/** room border (office.css) on each side */
const FRAME = 6;
const MIN_Z = 0.25;
const MAX_Z = 3;
const STEP = 1.25;

const ROLE_COLOR = Object.fromEntries(Object.entries(ROLES).map(([r, v]) => [r, v.color])) as Record<Role, string>;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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

interface Cam {
  z: number;
  x: number;
  y: number;
}

/** Zoom and pan of the scene inside the viewport. Starts fitted and stays fitted on resize until the user zooms. */
function useCamera(vp: React.RefObject<HTMLDivElement | null>, roomW: number, roomH: number) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [cam, setCam] = useState<Cam>({ z: 1, x: 0, y: 0 });
  const fitted = useRef(true);

  useLayoutEffect(() => {
    const el = vp.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [vp]);

  const fitCam = useCallback((): Cam => {
    const z = clamp(Math.min((size.w - 24) / roomW, (size.h - 24) / roomH), MIN_Z, 1.5);
    return { z, x: (size.w - roomW * z) / 2, y: (size.h - roomH * z) / 2 };
  }, [size.w, size.h, roomW, roomH]);

  useLayoutEffect(() => {
    if (fitted.current && size.w > 0) setCam(fitCam());
  }, [fitCam, size.w]);

  // keep at least a corner of the room in view
  const keep = useCallback(
    (c: Cam): Cam => {
      const m = 80;
      return { z: c.z, x: clamp(c.x, m - roomW * c.z, size.w - m), y: clamp(c.y, m - roomH * c.z, size.h - m) };
    },
    [roomW, roomH, size.w, size.h],
  );

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number) => {
      fitted.current = false;
      setCam((c) => {
        const z = clamp(c.z * factor, MIN_Z, MAX_Z);
        const k = z / c.z;
        return keep({ z, x: cx - (cx - c.x) * k, y: cy - (cy - c.y) * k });
      });
    },
    [keep],
  );
  const panBy = useCallback(
    (dx: number, dy: number) => {
      fitted.current = false;
      setCam((c) => keep({ ...c, x: c.x + dx, y: c.y + dy }));
    },
    [keep],
  );
  const fit = useCallback(() => {
    fitted.current = true;
    setCam(fitCam());
  }, [fitCam]);

  return { cam, size, zoomAt, panBy, fit };
}

interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Reserve actual label positions in room coordinates. A speech bubble may also
 * meet the name of a person in the row above, especially while they walk. */
function stack(items: (LabelBox & { id: string })[], step: number, placed: LabelBox[]) {
  const out = new Map<string, number>();
  for (const item of items.sort((a, b) => a.y - b.y || a.x - b.x)) {
    let level = 0;
    const overlaps = (p: LabelBox) =>
      Math.abs(p.x - item.x) < (p.w + item.w) / 2 + 4 &&
      Math.abs(p.y - (item.y + level * step)) < (p.h + item.h) / 2 + 2;
    while (placed.some(overlaps)) level++;
    placed.push({ ...item, y: item.y + level * step });
    out.set(item.id, level);
  }
  return out;
}

export function Office({ project, update, me }: TabProps) {
  const t = useT();
  const team = useTeam();
  const theme = useTheme();
  const reduced = usePrefersReducedMotion();
  const vp = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [openTicket, setOpenTicket] = useState<Ticket | null>(null);
  const [toast, setToast] = useState<{ n: number; text: string; vars?: Record<string, string | number> } | null>(null);

  // Every colleague has a Team desk (stable plan); only the ones online are in the office.
  const colleagues = team.filter((m) => !m.me).sort((a, b) => a.id.localeCompare(b.id));
  const deskIds = [HUMAN, ...colleagues.map((m) => colleagueActor(m.id))];
  const memberOf = (actor: string) => colleagues.find((m) => colleagueActor(m.id) === actor);
  const self = team.find((m) => m.me);

  // The plan only depends on who is in the team, not on what they do.
  const teamKey = project.agents.map((a) => `${a.id}:${a.role}`).join() + "|" + deskIds.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => officeLayout(project.agents, ROLE_COLOR, deskIds), [teamKey]);
  const humans: HumanActor[] = [
    { actor: HUMAN, name: me },
    ...colleagues
      .filter((m) => m.online)
      .map((m) => ({ actor: colleagueActor(m.id), name: m.name, activity: m.activity, vars: m.activityVars, ticketId: m.ticketId })),
  ];
  const { views: actors, poke } = useOfficeActors(project, layout, reduced, humans);

  const roomW = layout.w * T_PX + 2 * FRAME;
  const roomH = layout.h * T_PX + 2 * FRAME;
  const { cam, size, zoomAt, panBy, fit } = useCamera(vp, roomW, roomH);
  const inv = clamp(1 / cam.z, 1, 1.7);

  const notify = useCallback((text: string, vars?: Record<string, string | number>) => setToast((x) => ({ n: (x?.n ?? 0) + 1, text, vars })), []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const assign = (ticketId: string, to: string) => {
    const member = memberOf(to);
    const who = to === HUMAN ? { kind: "human" as const, id: me } : member ? { kind: "human" as const, id: member.name } : { kind: "agent" as const, id: to };
    update((p) => assignTicket(p, ticketId, who, me));
  };
  const agentOf = (id: string) => project.agents.find((a) => a.id === id);

  // ---- wheel, drag and pinch on the viewport ----
  const camRef = useRef({ zoomAt, panBy });
  camRef.current = { zoomAt, panBy };
  useEffect(() => {
    const el = vp.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest(".office__card")) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) camRef.current.zoomAt(Math.exp(clamp(-e.deltaY * unit, -120, 120) * 0.002), e.clientX - r.left, e.clientY - r.top);
      else camRef.current.panBy(-e.deltaX * unit, -e.deltaY * unit);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; dist?: number }>({ moved: false });
  const [panning, setPanning] = useState(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as Element).closest(".office__card, .office__person, .office__toast")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { moved: false };
    setPanning(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const ps = pointers.current;
    const prev = ps.get(e.pointerId);
    if (!prev) return;
    if (ps.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      if (!gesture.current.moved && Math.hypot(dx, dy) < 4) return;
      gesture.current.moved = true;
      panBy(dx, dy);
      ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a, b] = [...ps.values()];
    const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    const r = e.currentTarget.getBoundingClientRect();
    if (gesture.current.dist) zoomAt(dist / gesture.current.dist, (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top);
    gesture.current = { moved: true, dist };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current.dist = undefined;
    if (pointers.current.size === 0) setPanning(false);
  };

  // ---- card: Escape and clicks outside close it ----
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element;
      // language and theme toggles keep the card open
      if (!el.closest?.(".office__card, .office__person, .lang-toggle, .theme-toggle")) setSelected(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [selected]);
  useEffect(() => {
    if (selected && !actors.has(selected)) setSelected(null);
  }, [selected, actors]);

  // ---- labels: names and bubbles of people next to each other are stacked ----
  const nameOf = (id: string) => (id === HUMAN ? me : (memberOf(id)?.name ?? agentOf(id)?.name ?? ""));
  const bubbleText = (b: Bubble) => (b.tone === "work" ? b.text : t(b.text, b.vars));
  // Match .office__name and .office__bubble offsets and line heights.
  const labels: LabelBox[] = [];
  const drops = stack(
    [...actors].map(([id, v]) => ({
      id, x: v.x * T_PX, y: v.y * T_PX + 5 + 10 * inv,
      w: Math.min(110, nameOf(id).length * 6.2 + 16) * inv, h: 20 * inv,
    })),
    22 * inv, labels,
  );
  const lifts = stack(
    [...actors]
      .filter(([, v]) => v.bubble && v.pose !== "walk")
      .map(([id, v]) => {
        const b = v.bubble!;
        const chars = bubbleText(b).length + (b.key ? b.key.length + 1 : 0);
        return {
          id, x: v.x * T_PX, y: v.y * T_PX - CHAR_H * S - 10 - 12 * inv,
          w: (b.tone === "ask" ? 30 : Math.min(124, chars * 6.4 + 20)) * inv, h: 24 * inv,
        };
      }),
    -27 * inv, labels,
  );

  const selView = selected ? actors.get(selected) : undefined;

  return (
    <div className="office">
      <div
        ref={vp}
        className={`office__viewport ${panning && gesture.current.moved ? "is-panning" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          if (!(e.target as Element).closest(".office__card, .office__person, .office__toast")) fit();
        }}
      >
        <div
          className={`office__room ${reduced ? "is-reduced" : ""} ${theme === "dark" ? "is-night" : ""}`}
          data-theme-exempt
          style={
            {
              ...floorStyle(S),
              width: layout.w * T_PX,
              height: layout.h * T_PX,
              transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`,
              "--inv": inv,
            } as CSSProperties
          }
        >
          <div className="office__wall" style={{ ...wallStyle(S), height: layout.wall * T_PX }} />

          {layout.zones.map((z) => (
            <div
              key={z.key}
              className={`office__zone office__zone--${z.key}`}
              style={{ left: z.x * T_PX, top: z.y * T_PX, width: z.w * T_PX, height: z.h * T_PX, "--zone": z.color } as CSSProperties}
            >
              <span className="office__zone-label">
                <T k={z.label} />
              </span>
            </div>
          ))}

          {layout.pieces
            .filter((piece) => piece.kind !== "whiteboard")
            .map((piece) => {
              const member = piece.owner ? memberOf(piece.owner) : undefined;
              return (
                <PieceView
                  key={piece.key}
                  piece={piece}
                  agent={piece.owner ? agentOf(piece.owner) : undefined}
                  member={member}
                  onDrop={piece.owner ? (id) => assign(id, piece.owner!) : undefined}
                />
              );
            })}

          <Whiteboard project={project} piece={layout.whiteboard} />

          {[...actors].map(([id, v]) => {
            const agent = agentOf(id);
            const member = memberOf(id);
            return (
              <Person
                key={id}
                id={id}
                view={v}
                name={nameOf(id)}
                seed={agent ? (agent.avatar ?? seedOf(agent.id)) : member ? member.seed : (self?.seed ?? seedOf(me))}
                role={agent?.role}
                color={agent ? ROLES[agent.role].color : member ? member.color : "#1d1d1b"}
                kind={agent ? "agent" : id === HUMAN ? "me" : "colleague"}
                bubbleText={v.bubble ? bubbleText(v.bubble) : ""}
                lift={lifts.get(id) ?? 0}
                drop={drops.get(id) ?? 0}
                reduced={reduced}
                active={selected === id || hovered === id}
                onHover={(on) => setHovered((h) => (on ? id : h === id ? null : h))}
                onSelect={() => setSelected((s) => (s === id ? null : id))}
                onDrop={(tk) => assign(tk, id)}
              />
            );
          })}
        </div>

        {selected && selView && (
          <PersonCard
            id={selected}
            anchor={{
              x: cam.x + FRAME * cam.z + selView.x * T_PX * cam.z,
              top: cam.y + FRAME * cam.z + (selView.y * T_PX - CHAR_H * S) * cam.z,
              feet: cam.y + FRAME * cam.z + selView.y * T_PX * cam.z,
              half: (CHAR_W * S * cam.z) / 2,
            }}
            box={size}
            project={project}
            update={update}
            me={me}
            member={memberOf(selected)}
            onClose={() => setSelected(null)}
            onOpenTicket={(tk) => {
              setSelected(null);
              setOpenTicket(tk);
            }}
            notify={notify}
            poke={poke}
          />
        )}

        {toast && (
          <div key={toast.n} className="office__toast" role="status">
            {t(toast.text, toast.vars)}
          </div>
        )}
      </div>

      <div className="office__bar">
        <ul className="office__legend">
          <li>
            <i className="office__key office__key--work" />
            <T k="arbeitet am Schreibtisch" />
          </li>
          <li>
            <i className="office__key office__key--ask">?</i>
            <T k="wartet auf Antwort" />
          </li>
          <li>
            <i className="office__key office__key--paper" />
            <T k="bringt ein Ticket vorbei" />
          </li>
          <li>
            <i className="office__key office__key--human" />
            <T k="Mensch im Team" />
          </li>
          <li>
            <i className="office__key office__key--free">☕</i>
            <T k="frei" />
          </li>
        </ul>
        <div className="office__zoom" role="group" aria-label={t("Zoom")}>
          <button type="button" className="office__zoom-btn" aria-label={t("Verkleinern")} title={t("Verkleinern")} onClick={() => zoomAt(1 / STEP, size.w / 2, size.h / 2)}>
            −
          </button>
          <button type="button" className="office__zoom-pct" title={t("Auf 100 % zoomen")} onClick={() => zoomAt(1 / cam.z, size.w / 2, size.h / 2)}>
            {Math.round(cam.z * 100)} %
          </button>
          <button type="button" className="office__zoom-btn" aria-label={t("Vergrößern")} title={t("Vergrößern")} onClick={() => zoomAt(STEP, size.w / 2, size.h / 2)}>
            +
          </button>
          <button type="button" className="office__zoom-fit" onClick={fit}>
            <T k="Einpassen" />
          </button>
        </div>
        <p className="office__tip" title={t("Ticket aus dem Pool auf einen Schreibtisch ziehen, um zuzuweisen. Person anklicken für Aktionen. Strg/⌘ + Mausrad zoomt, Ziehen verschiebt.")}>
          {t("Ticket aus dem Pool auf einen Schreibtisch ziehen, um zuzuweisen. Person anklicken für Aktionen. Strg/⌘ + Mausrad zoomt, Ziehen verschiebt.")}
        </p>
      </div>

      {openTicket && <TicketDialog ticket={openTicket} project={project} update={update} me={me} onClose={() => setOpenTicket(null)} />}
    </div>
  );
}

// ---------- Furniture ----------

function PieceView({ piece, agent, member, onDrop }: { piece: Piece; agent?: Agent; member?: TeamMember; onDrop?: (ticketId: string) => void }) {
  const t = useT();
  const drop = useDrop(onDrop ?? (() => {}));
  const [w, h] = FURNITURE_SIZE[piece.kind];
  // chairs stay behind whoever sits on them; everything else sorts by its bottom edge
  const z = Math.round((piece.kind === "chair" ? piece.y + 0.3 : piece.y + h) * 10);
  const isDesk = piece.kind === "desk";
  const mine = piece.owner === HUMAN;
  const active = isDesk && (mine || (member ? member.online : agent?.status === "working"));
  const title = !isDesk
    ? undefined
    : mine
      ? t("Team-Schreibtisch")
      : agent || member
        ? t("Schreibtisch von {name}", { name: (agent ?? member)!.name })
        : undefined;
  return (
    <div
      className={`office__piece office__piece--${piece.kind} ${active ? "is-on" : ""} ${drop.over ? "is-over" : ""}`}
      style={{ left: piece.x * T_PX, top: piece.y * T_PX, width: w * T_PX, height: h * T_PX, zIndex: z }}
      {...(onDrop ? drop.props : {})}
      title={title}
    >
      <Furniture kind={piece.kind} scale={S} active={active} accent={agent ? ROLES[agent.role].color : member ? member.color : mine ? "#f5a524" : undefined} />
    </div>
  );
}

const SHORT: Record<string, string> = { backlog: "Backlog", doing: "In Arbeit", qa: "QA", review: "Freigabe", done: "Fertig" };
/** Wall kanban board, wider than the pixel whiteboard so numbers and labels stay readable. */
const BOARD_TILES = 5;

function Whiteboard({ project, piece }: { project: Project; piece: Piece }) {
  const t = useT();
  return (
    <div className="office__board" style={{ left: (piece.x - 0.4) * T_PX, top: piece.y * T_PX, width: BOARD_TILES * T_PX, height: 1.3 * T_PX }} title={t("Kanban-Stand")}>
      <div className="office__board-surface">
        {COLUMNS.map((c) => {
          const n = project.tickets.filter((x) => x.status === c.id).length;
          return (
            <div key={c.id} className={`office__board-col office__board-col--${c.id}`}>
              <span className="office__board-label">{t(SHORT[c.id]!)}</span>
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
  name: string;
  seed: number;
  role?: Role;
  color: string;
  kind: "agent" | "me" | "colleague";
  bubbleText: string;
  lift: number;
  drop: number;
  reduced: boolean;
  active: boolean;
  onHover: (on: boolean) => void;
  onSelect: () => void;
  onDrop: (ticketId: string) => void;
}) {
  const { view } = props;
  const drop = useDrop(props.onDrop);
  const moving = view.pose === "walk";
  const style = {
    transform: `translate(${view.x * T_PX - (CHAR_W * S) / 2}px, ${view.y * T_PX - CHAR_H * S}px)`,
    transitionDuration: `${props.reduced ? 0 : view.dur}ms`,
    zIndex: Math.round(view.y * 10) + 5,
    width: CHAR_W * S,
    height: CHAR_H * S,
    "--lift": props.lift,
    "--drop": props.drop,
  } as CSSProperties;
  const kindClass = props.kind === "agent" ? "" : props.kind === "me" ? "is-human is-me" : "is-colleague";
  return (
    <div
      className={`office__person ${kindClass} ${moving ? "is-walking" : ""} ${props.active ? "is-active" : ""} ${drop.over ? "is-over" : ""}`}
      style={style}
      data-person={props.name}
      onMouseEnter={() => props.onHover(true)}
      onMouseLeave={() => props.onHover(false)}
      onClick={(e) => {
        e.stopPropagation();
        props.onSelect();
      }}
      {...drop.props}
    >
      <span className="office__shadow" />
      <Character seed={props.seed} role={props.role} pose={view.pose} facing={view.facing} scale={S} className="office__sprite" />
      {view.paper && <span className={`office__paper office__paper--${view.facing}`}>{view.paper}</span>}
      {view.bubble && !moving && <SpeechBubble bubble={view.bubble} text={props.bubbleText} />}
      <span className="office__name" style={{ "--role": props.color } as CSSProperties}>
        {props.name}
      </span>
    </div>
  );
}

function SpeechBubble({ bubble, text }: { bubble: Bubble; text: string }) {
  if (bubble.tone === "ask") return <span className="office__bubble office__bubble--ask">?</span>;
  return (
    <span className={`office__bubble office__bubble--${bubble.tone}`}>
      {bubble.key && <b>{bubble.key}</b>}
      <span>{text}</span>
    </span>
  );
}

// ---------- Card with actions ----------

interface CardProps {
  id: string;
  anchor: { x: number; top: number; feet: number; half: number };
  box: { w: number; h: number };
  project: Project;
  update: TabProps["update"];
  me: string;
  member?: TeamMember;
  onClose: () => void;
  onOpenTicket: (t: Ticket) => void;
  notify: (text: string, vars?: Record<string, string | number>) => void;
  poke: Poke;
}

/** Places the card next to the person (right, else left), inside the viewport. */
function usePlacement(anchor: CardProps["anchor"], box: CardProps["box"]) {
  const ref = useRef<HTMLDivElement>(null);
  const [dim, setDim] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setDim((d) => (d.w === el.offsetWidth && d.h === el.offsetHeight ? d : { w: el.offsetWidth, h: el.offsetHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const m = 8;
  const gap = anchor.half + 12;
  let left = anchor.x + gap;
  let top = clamp(anchor.top - 8, m, box.h - dim.h - m);
  if (left + dim.w > box.w - m) left = anchor.x - gap - dim.w;
  if (left < m) {
    // no room beside the person: centered above or below
    left = clamp(anchor.x - dim.w / 2, m, box.w - dim.w - m);
    top = anchor.feet + 12 + dim.h < box.h - m ? anchor.feet + 12 : Math.max(m, anchor.top - 12 - dim.h);
  }
  const style: CSSProperties = { left, top: Math.max(m, top), maxHeight: box.h - 2 * m, visibility: dim.w ? "visible" : "hidden" };
  return { ref, style };
}

function PersonCard(props: CardProps) {
  const { id, project, me, member } = props;
  const t = useT();
  const { ref, style } = usePlacement(props.anchor, props.box);
  const agent = project.agents.find((a) => a.id === id);

  let body: ReactNode;
  let head: ReactNode;
  if (agent) {
    head = (
      <>
        <AgentAvatar agent={agent} size={34} />
        <span className="office__card-who">
          <strong>{agent.name}</strong>
          <span className="office__card-role" style={{ color: ROLES[agent.role].color }}>
            {t("{role}-Agent", { role: t(ROLES[agent.role].label) })}
          </span>
        </span>
      </>
    );
    body = <AgentActions {...props} agent={agent} />;
  } else if (member) {
    head = (
      <>
        <PersonAvatar name={member.name} seed={member.seed} size={34} />
        <span className="office__card-who">
          <strong>{member.name}</strong>
          <span className="office__card-role">{member.title ?? t("Teammitglied")}</span>
        </span>
      </>
    );
    body = <ColleagueActions {...props} member={member} />;
  } else {
    head = (
      <>
        <PersonAvatar name={me} size={34} />
        <span className="office__card-who">
          <strong>{me}</strong>
          <span className="office__card-role">{t("Du · Team, gibt frei")}</span>
        </span>
      </>
    );
    body = <MyActions {...props} />;
  }

  return (
    <div ref={ref} className="office__card" style={style} role="dialog" aria-label={agent?.name ?? member?.name ?? me} onClick={(e) => e.stopPropagation()}>
      <div className="office__card-head">
        {head}
        <button type="button" className="office__card-x" aria-label={t("Schließen")} title={t("Schließen")} onClick={props.onClose}>
          ×
        </button>
      </div>
      {body}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="office__sec">
      <h4 className="office__sec-title">
        <T k={title} />
      </h4>
      {children}
    </section>
  );
}

function TicketLine({ ticket }: { ticket: Ticket }) {
  return (
    <span className="office__tline" title={`${ticket.key}: ${ticket.title}`}>
      <span className="ticket__key">{ticket.key}</span>
      <span className="office__tline-title">{ticket.title}</span>
    </span>
  );
}

/** Answer options of an open question. */
function AnswerQuestion({ q, project, update, me, notify, onClose, withAgent }: CardProps & { q: Question; withAgent?: boolean }) {
  const agent = project.agents.find((a) => a.id === q.agentId);
  return (
    <div className="office__q">
      {withAgent && agent && <span className="office__q-from">{agent.name}</span>}
      <p className="office__q-text">{q.text}</p>
      <div className="office__opts">
        {q.options.map((o) => (
          <button
            key={o}
            type="button"
            className="office__opt"
            onClick={() => {
              update((p) => answerQuestion(p, q.id, o, me));
              notify("Antwort an {name} gesendet", { name: agent?.name ?? "Agent" });
              onClose();
            }}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Approve or send back a ticket in review. */
function ReviewItem({ ticket, update, me, notify, onClose }: CardProps & { ticket: Ticket }) {
  const t = useT();
  const [back, setBack] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="office__review">
      <TicketLine ticket={ticket} />
      {back ? (
        <form
          className="office__back"
          onSubmit={(e) => {
            e.preventDefault();
            const report = reason.trim() || t("Bitte nachbessern.");
            update((p) => requestFix(p, ticket.id, report, me));
            notify("{key} zurückgegeben", { key: ticket.key });
            onClose();
          }}
        >
          <input className="office__input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Kurzer Grund …")} aria-label={t("Grund")} />
          <div className="office__actions">
            <button type="submit" className="btn btn--sm office__danger">
              <T k="Zurückgeben" />
            </button>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setBack(false)}>
              <T k="Abbrechen" />
            </button>
          </div>
        </form>
      ) : (
        <div className="office__actions">
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => {
              update((p) => approveTicket(p, ticket.id, me));
              notify("{key} freigegeben", { key: ticket.key });
              onClose();
            }}
          >
            <T k="Freigeben" />
          </button>
          <button type="button" className="btn btn--sm" onClick={() => setBack(true)}>
            <T k="Zurückgeben" />
          </button>
        </div>
      )}
    </div>
  );
}

const rank = (t: Ticket) => PRIORITIES.indexOf(t.priority);

function AgentActions(props: CardProps & { agent: Agent }) {
  const { agent, project, update, me, notify, onClose } = props;
  const t = useT();
  const [pickAgent, setPickAgent] = useState(false);
  const ticket = project.tickets.find((x) => x.id === agent.ticketId);
  const question = project.questions.find((q) => q.agentId === agent.id && !q.answer);
  const reviews = project.tickets.filter((x) => x.status === "review" && x.assignee?.kind === "agent" && x.assignee.id === agent.id);
  const reports = (agent.role === "qa" ? project.tickets.filter((x) => x.report && x.status === "doing") : ticket?.report ? [ticket] : []).slice(0, 3);
  const backlog = project.tickets
    .filter((x) => x.status === "backlog")
    .sort((a, b) => Number(b.role === agent.role) - Number(a.role === agent.role) || rank(a) - rank(b))
    .slice(0, 5);
  const assignTo = (tk: Ticket, to: Agent | "me") => {
    update((p) => assignTicket(p, tk.id, to === "me" ? { kind: "human", id: me } : { kind: "agent", id: to.id }, me));
    notify("{key} an {name} zugewiesen", { key: tk.key, name: to === "me" ? me : to.name });
    onClose();
  };

  return (
    <>
      <div className="office__card-state">
        <span className={`office__pill office__pill--${agent.status}`}>
          <T k={AGENT_STATUS[agent.status]} />
        </span>
        {agent.step && <span className="office__card-step">{agent.step}</span>}
      </div>
      {ticket && (
        <p className="office__card-ticket">
          <TicketLine ticket={ticket} />
        </p>
      )}

      {question && (
        <Section title="Rückfrage beantworten">
          <AnswerQuestion {...props} q={question} />
        </Section>
      )}

      {reviews.length > 0 && (
        <Section title="Zur Freigabe">
          {reviews.map((x) => (
            <ReviewItem key={x.id} {...props} ticket={x} />
          ))}
        </Section>
      )}

      {reports.length > 0 && (
        <Section title="Testbericht">
          {reports.map((x) => (
            <div key={x.id} className="office__report">
              <TicketLine ticket={x} />
              <p>{x.report}</p>
            </div>
          ))}
        </Section>
      )}

      {ticket && !question && (
        <Section title="Aktionen">
          <div className="office__actions">
            <button type="button" className="btn btn--sm" onClick={() => props.onOpenTicket(ticket)}>
              <T k="Ticket öffnen" />
            </button>
            <button type="button" className={`btn btn--sm ${pickAgent ? "is-on" : ""}`} aria-expanded={pickAgent} onClick={() => setPickAgent((v) => !v)}>
              <T k="Neu zuweisen" />
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                update((p) => moveTicket(assignTicket(p, ticket.id, undefined, me), ticket.id, "backlog"));
                notify("{key} pausiert, zurück im Backlog", { key: ticket.key });
                onClose();
              }}
            >
              <T k="Pausieren" />
            </button>
          </div>
          {pickAgent && (
            <div className="office__picks">
              {project.agents
                .filter((a) => a.id !== agent.id)
                .sort((a, b) => Number(b.role === ticket.role) - Number(a.role === ticket.role))
                .map((a) => (
                  <button key={a.id} type="button" className="office__pick" onClick={() => assignTo(ticket, a)}>
                    <AgentAvatar agent={a} size={20} />
                    <span className="office__pick-name">{a.name}</span>
                    <span className={`office__pill office__pill--${a.status}`}>
                      <T k={AGENT_STATUS[a.status]} />
                    </span>
                  </button>
                ))}
              <button type="button" className="office__pick" onClick={() => assignTo(ticket, "me")}>
                <PersonAvatar name={me} size={20} />
                <span className="office__pick-name">{t("Mir selbst")}</span>
              </button>
            </div>
          )}
        </Section>
      )}

      {!ticket && !question && (
        <Section title="Ticket zuweisen">
          {backlog.length === 0 ? (
            <p className="office__muted">{t("Kein offenes Ticket im Backlog.")}</p>
          ) : (
            <div className="office__picks">
              {backlog.map((x) => (
                <button key={x.id} type="button" className="office__pick" onClick={() => assignTo(x, agent)}>
                  <TicketLine ticket={x} />
                </button>
              ))}
            </div>
          )}
        </Section>
      )}
    </>
  );
}

function MyActions(props: CardProps) {
  const { project } = props;
  const t = useT();
  const questions = project.questions.filter((q) => !q.answer);
  const reviews = project.tickets.filter((x) => x.status === "review");
  return (
    <>
      <div className="office__card-state">
        <span className="office__pill office__pill--online">
          <T k="Online" />
        </span>
        <span className="office__card-step">{t(questions.length === 1 ? "{n} offene Rückfrage, {r} zur Freigabe" : "{n} offene Rückfragen, {r} zur Freigabe", { n: questions.length, r: reviews.length })}</span>
      </div>
      {questions.length > 0 && (
        <Section title="Offene Rückfragen">
          {questions.map((q) => (
            <AnswerQuestion key={q.id} {...props} q={q} withAgent />
          ))}
        </Section>
      )}
      {reviews.length > 0 && (
        <Section title="Zur Freigabe">
          {reviews.map((x) => (
            <ReviewItem key={x.id} {...props} ticket={x} />
          ))}
        </Section>
      )}
      {questions.length === 0 && reviews.length === 0 && <p className="office__muted">{t("Nichts zu tun: keine Rückfragen, keine Freigaben.")}</p>}
    </>
  );
}

function ColleagueActions(props: CardProps & { member: TeamMember }) {
  const { member, project, notify, poke, onClose } = props;
  const t = useT();
  const ticket = member.ticketId ? project.tickets.find((x) => x.id === member.ticketId) : undefined;
  const actor = colleagueActor(member.id);
  return (
    <>
      <div className="office__card-state">
        <span className={`office__pill office__pill--${member.online ? "online" : "idle"}`}>
          <T k={member.online ? "Online" : "Offline"} />
        </span>
        {member.demo && (
          <span className="office__pill">
            <T k="Demo" />
          </span>
        )}
      </div>
      {member.activity && <p className="office__card-activity">{t(member.activity, member.activityVars)}</p>}
      {ticket && (
        <p className="office__card-ticket">
          <TicketLine ticket={ticket} />
        </p>
      )}
      <Section title="Aktionen">
        <div className="office__actions">
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => {
              poke(HUMAN, actor, { tone: "ping", text: "Ping!" });
              notify("Ping an {name} gesendet", { name: member.name });
              onClose();
            }}
          >
            <T k="Anpingen" />
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => {
              poke(HUMAN, actor, { tone: "ping", text: "@{name}", vars: { name: member.name.split(" ")[0]! } });
              notify(ticket ? "{name} in {key} erwähnt" : "{name} erwähnt", { name: member.name, key: ticket?.key ?? "" });
              onClose();
            }}
          >
            <T k="Erwähnen" />
          </button>
          {ticket && (
            <button type="button" className="btn btn--sm" onClick={() => props.onOpenTicket(ticket)}>
              <T k="Ticket öffnen" />
            </button>
          )}
        </div>
      </Section>
    </>
  );
}
