// Office view of the orchestrator: a top-down 2D pixel office where the agents sit at their desks and show
// what the server says they do (step, ticket, waiting for an answer) and carry tickets to each other when
// they exchange a message. The humans of the team sit at the Team desks and bring their answer to an agent
// when they decide a question. Agent desks and agents are drop targets for tickets from the task pool;
// clicking a person opens a card with the actions for their state.
// The scene can be zoomed (Ctrl/⌘ + wheel, pinch, +/−) and panned (drag, wheel).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AgentAvatar, PersonAvatar, usePersonSeed } from "../../components/AgentAvatar";
import { CHAR_H, CHAR_W, Character, seedOf } from "../../components/sprites/Character";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useT } from "../../lib/i18n";
import { COLUMNS, PRIORITIES, ROLES } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import { useTheme } from "../../lib/theme";
import type { BuildAgent, BuildDecision, BuildRole as Role, BuildTask } from "../../../../shared/build";
import { useDrop } from "../board/dnd";
import { AGENT_STATE_LABEL, LOCK_REASON, openDecisionOf, useLive, type Live } from "../board/live";
import { TicketDialog } from "../board/TicketDialog";
import { FURNITURE_SIZE, Furniture, TILE, floorStyle, wallStyle } from "./furniture";
import { HUMAN, colleagueActor, officeLayout, type Piece } from "./layout";
import { useOfficeActors, type ActorView, type Bubble, type HumanActor } from "./useOfficeActors";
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
/** CSS modifier of an agent status for the pill; "done" looks like idle. */
const pillOf = (a: BuildAgent) => (a.status === "done" ? "idle" : a.status);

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

export function Office({ me }: { me: string }) {
  const t = useT();
  const live = useLive();
  const { updateTicket } = useBuild();
  const team = useTeam();
  const theme = useTheme();
  const reduced = usePrefersReducedMotion();
  const mySeed = usePersonSeed(me);
  const vp = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [openTicket, setOpenTicket] = useState<string | null>(null);
  const [toast, setToast] = useState<{ n: number; text: string; vars?: Record<string, string | number> } | null>(null);

  // Every colleague has a Team desk (stable plan); only the ones online are in the office.
  const colleagues = team.filter((m) => !m.me).sort((a, b) => a.id.localeCompare(b.id));
  const deskIds = [HUMAN, ...colleagues.map((m) => colleagueActor(m.id))];
  const memberOf = (actor: string) => colleagues.find((m) => colleagueActor(m.id) === actor);
  const self = team.find((m) => m.me);

  // The plan only depends on who is in the team, not on what they do.
  const teamKey = live.team.map((a) => `${a.id}:${a.role}`).join() + "|" + deskIds.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => officeLayout(live.team, ROLE_COLOR, deskIds), [teamKey]);
  const humans: HumanActor[] = [
    { actor: HUMAN, name: me },
    ...colleagues.filter((m) => m.online).map((m) => ({ actor: colleagueActor(m.id), name: m.name })),
  ];
  const actors = useOfficeActors(live, layout, reduced, humans);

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

  // Tickets can only be handed to agents (the server knows no human assignees), and not while the team plans or builds.
  const assign = (ticketId: string, agentId: string) => void updateTicket(ticketId, { agentId });
  const agentOf = (id: string) => live.team.find((a) => a.id === id);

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
  const bubbleText = (b: Bubble) => (b.tone === "work" ? b.text : t(b.text));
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
  // Always show the server's current version of the ticket; the dialog closes if the ticket is gone.
  const dialogTicket = openTicket ? (live.tasks.find((x) => x.id === openTicket) ?? null) : null;
  const tip = live.locked
    ? "Das Team arbeitet gerade, Tickets sind gesperrt. Person anklicken für Aktionen. Strg/⌘ + Mausrad zoomt, Ziehen verschiebt."
    : "Ticket aus dem Pool auf einen Schreibtisch ziehen, um zuzuweisen. Person anklicken für Aktionen. Strg/⌘ + Mausrad zoomt, Ziehen verschiebt.";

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
              const agent = piece.owner ? agentOf(piece.owner) : undefined;
              const member = piece.owner ? memberOf(piece.owner) : undefined;
              return (
                <PieceView
                  key={piece.key}
                  piece={piece}
                  agent={agent}
                  member={member}
                  onDrop={agent && !live.locked ? (id) => assign(id, agent.id) : undefined}
                />
              );
            })}

          <Whiteboard live={live} piece={layout.whiteboard} />

          {[...actors].map(([id, v]) => {
            const agent = agentOf(id);
            const member = memberOf(id);
            return (
              <Person
                key={id}
                id={id}
                view={v}
                name={nameOf(id)}
                seed={agent ? (agent.avatar ?? seedOf(agent.id)) : member ? member.seed : (self?.seed ?? mySeed)}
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
                onDrop={(tk) => agent && assign(tk, agent.id)}
                droppable={!!agent && !live.locked}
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
            live={live}
            me={me}
            mySeed={self?.seed ?? mySeed}
            member={memberOf(selected)}
            onClose={() => setSelected(null)}
            onOpenTicket={(tk) => {
              setSelected(null);
              setOpenTicket(tk.id);
            }}
            notify={notify}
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
            <T k="arbeitet (Schritt in der Sprechblase)" />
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
            <T k="sitzt am Platz: bereit" />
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
        <p className="office__tip" title={t(tip)}>
          {t(tip)}
        </p>
      </div>

      {dialogTicket && <TicketDialog ticket={dialogTicket} onClose={() => setOpenTicket(null)} />}
    </div>
  );
}

// ---------- Furniture ----------

function PieceView({ piece, agent, member, onDrop }: { piece: Piece; agent?: BuildAgent; member?: TeamMember; onDrop?: (ticketId: string) => void }) {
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

function Whiteboard({ live, piece }: { live: Live; piece: Piece }) {
  const t = useT();
  return (
    <div className="office__board" style={{ left: (piece.x - 0.4) * T_PX, top: piece.y * T_PX, width: BOARD_TILES * T_PX, height: 1.3 * T_PX }} title={t("Kanban-Stand")}>
      <div className="office__board-surface">
        {COLUMNS.map((c) => {
          const n = live.tasks.filter((x) => x.status === c.id).length;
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
  droppable: boolean;
}) {
  const { view } = props;
  const drop = useDrop(props.onDrop, props.droppable);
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
  live: Live;
  me: string;
  mySeed: number;
  member?: TeamMember;
  onClose: () => void;
  onOpenTicket: (t: BuildTask) => void;
  notify: (text: string, vars?: Record<string, string | number>) => void;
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
  const { id, live, me, member } = props;
  const t = useT();
  const { ref, style } = usePlacement(props.anchor, props.box);
  const agent = live.team.find((a) => a.id === id);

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
          <span className="office__card-role">{t(member.title ?? "Teammitglied")}</span>
        </span>
      </>
    );
    body = (
      <div className="office__card-state">
        <span className={`office__pill office__pill--${member.online ? "online" : "idle"}`}>
          <T k={member.online ? "Online" : "Offline"} />
        </span>
      </div>
    );
  } else {
    head = (
      <>
        <PersonAvatar name={me} seed={props.mySeed} size={34} />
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

function TicketLine({ ticket }: { ticket: BuildTask }) {
  return (
    <span className="office__tline" title={`${ticket.key}: ${ticket.title}`}>
      <span className="ticket__key">{ticket.key}</span>
      <span className="office__tline-title">{ticket.title}</span>
    </span>
  );
}

/** Answer options of an open question. The first valid answer wins on the server (F07). */
function AnswerQuestion({ q, live, notify, onClose, withAgent }: CardProps & { q: BuildDecision; withAgent?: boolean }) {
  const { answerDecision, busy } = useBuild();
  const agent = live.team.find((a) => a.id === q.agentId);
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
            disabled={busy}
            onClick={async () => {
              if (!(await answerDecision(q.id, o))) return;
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

const rank = (t: BuildTask) => PRIORITIES.indexOf(t.priority);

function AgentActions(props: CardProps & { agent: BuildAgent }) {
  const { agent, live, notify, onClose } = props;
  const t = useT();
  const { updateTicket, busy } = useBuild();
  const [pickAgent, setPickAgent] = useState(false);
  const ticket = live.tasks.find((x) => x.id === agent.ticketId);
  const question = openDecisionOf(agent.id, live.decisions);
  const reports = (agent.role === "qa" ? live.tasks.filter((x) => x.report && x.status === "doing") : ticket?.report ? [ticket] : []).slice(0, 3);
  const backlog = live.tasks
    .filter((x) => x.status === "backlog")
    .sort((a, b) => Number(b.role === agent.role) - Number(a.role === agent.role) || rank(a) - rank(b))
    .slice(0, 5);
  // the server refuses ticket changes while the team plans or builds
  const blocked = live.locked || busy;
  const lockTitle = live.locked ? t(LOCK_REASON) : undefined;
  const assignTo = async (tk: BuildTask, to: BuildAgent) => {
    if (!(await updateTicket(tk.id, { agentId: to.id }))) return;
    notify("{key} an {name} zugewiesen", { key: tk.key, name: to.name });
    onClose();
  };
  const open = ticket && ticket.status !== "done" ? ticket : undefined;

  return (
    <>
      <div className="office__card-state">
        <span className={`office__pill office__pill--${pillOf(agent)}`}>
          <T k={AGENT_STATE_LABEL[agent.status]} />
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
            {open && (
              <>
                <button
                  type="button"
                  className={`btn btn--sm ${pickAgent ? "is-on" : ""}`}
                  aria-expanded={pickAgent}
                  disabled={blocked}
                  title={lockTitle}
                  onClick={() => setPickAgent((v) => !v)}
                >
                  <T k="Neu zuweisen" />
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={blocked}
                  title={lockTitle}
                  onClick={async () => {
                    if (!(await updateTicket(open.id, { agentId: null, status: "backlog" }))) return;
                    notify("{key} pausiert, zurück im Backlog", { key: open.key });
                    onClose();
                  }}
                >
                  <T k="Pausieren" />
                </button>
              </>
            )}
          </div>
          {open && pickAgent && !blocked && (
            <div className="office__picks">
              {live.team
                .filter((a) => a.id !== agent.id)
                .sort((a, b) => Number(b.role === open.role) - Number(a.role === open.role))
                .map((a) => (
                  <button key={a.id} type="button" className="office__pick" onClick={() => void assignTo(open, a)}>
                    <AgentAvatar agent={a} size={20} />
                    <span className="office__pick-name">{a.name}</span>
                    <span className={`office__pill office__pill--${pillOf(a)}`}>
                      <T k={AGENT_STATE_LABEL[a.status]} />
                    </span>
                  </button>
                ))}
            </div>
          )}
        </Section>
      )}

      {!open && !question && (
        <Section title="Ticket zuweisen">
          {live.locked ? (
            <p className="office__muted">{t(LOCK_REASON)}</p>
          ) : backlog.length === 0 ? (
            <p className="office__muted">{t("Kein offenes Ticket im Backlog.")}</p>
          ) : (
            <div className="office__picks">
              {backlog.map((x) => (
                <button key={x.id} type="button" className="office__pick" disabled={busy} onClick={() => void assignTo(x, agent)}>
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
  const { live } = props;
  const t = useT();
  const questions = live.decisions.filter((q) => !q.answer);
  const reviews = live.tasks.filter((x) => x.status === "review");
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
            <div key={x.id} className="office__review">
              <TicketLine ticket={x} />
            </div>
          ))}
        </Section>
      )}
      {questions.length === 0 && reviews.length === 0 && <p className="office__muted">{t("Nichts zu tun: keine Rückfragen, keine Freigaben.")}</p>}
    </>
  );
}
