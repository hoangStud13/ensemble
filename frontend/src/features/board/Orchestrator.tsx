// Orchestrator view: the hierarchy (Team → PM → Frontend/Backend/QA) with what each agent does right now,
// task assignment by drag and drop, and the messages between agents as they appear in the server's event
// log, travelling along the connections. Nothing here is simulated.
// The diagram can be zoomed and panned (see zoom.ts); the message feed lives in the board's right rail.
import { useEffect, useState } from "react";
import { AgentAvatar, MeAvatar, PersonAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useT } from "../../lib/i18n";
import { ROLES, ROLE_ORDER } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import type { BuildAgent, BuildEvent, BuildTask } from "../../../../shared/build";
import type { TabProps } from "../../pages/WorkspacePage";
import { Office } from "../office/Office";
import { AgentName } from "./AgentName";
import { StatusBadge } from "./BoardView";
import { dragTicket, useDrop } from "./dnd";
import {
  LOCK_REASON,
  PHASE_LABEL,
  agentClass,
  byPriority,
  endpoint,
  isMessage,
  msgKind,
  openDecisionOf,
  timeOf,
  useLive,
  type Live,
  type MsgKind,
} from "./live";
import { PersonFace, useActivity, useMember } from "./People";
import { useZoomPan } from "./zoom";
import "./orchestrator.css";

const HUMAN = "human";
/** How long a message keeps travelling along its connection */
const RECENT_MS = 9_000;

const NODE_W = 220;
const NODE_H = 156;
const GAP = 28;
const TOP = 20;
const TEAM_HEAD = 48;
const MEMBER_H = 36;
const LEVEL_GAP = 46;
const LANE = 24;

type Pt = [number, number];
/** A route is a list of segments; a segment with c1/c2 is a cubic curve, otherwise a straight line. */
interface Seg {
  a: Pt;
  b: Pt;
  c1?: Pt;
  c2?: Pt;
}
interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const reverse = (r: Seg[]): Seg[] => [...r].reverse().map((s) => ({ a: s.b, b: s.a, c1: s.c2, c2: s.c1 }));
const move = (p: Pt | undefined, dx: number, dy: number): Pt | undefined => (p ? [p[0] + dx, p[1] + dy] : undefined);
/** Shift a tree route sideways so messages in opposite directions run on parallel lines. */
const offset = (r: Seg[], d: number): Seg[] =>
  r.map((s) => {
    const vertical = Math.abs(s.a[0] - s.b[0]) < Math.abs(s.a[1] - s.b[1]);
    const [dx, dy] = vertical ? [d, 0] : [0, -d];
    return { a: move(s.a, dx, dy)!, b: move(s.b, dx, dy)!, c1: move(s.c1, dx, dy), c2: move(s.c2, dx, dy) };
  });

function toPath(r: Seg[]): string {
  if (!r.length) return "";
  return (
    `M${r[0]!.a.join(" ")}` +
    r.map((s) => (s.c1 && s.c2 ? ` C${s.c1.join(" ")} ${s.c2.join(" ")} ${s.b.join(" ")}` : ` L${s.b.join(" ")}`)).join("")
  );
}

const KIND_LABEL: Record<MsgKind, string> = {
  delegate: "zugewiesen",
  handoff: "an QA",
  return: "zurück",
  review: "zur Freigabe",
  answer: "Antwort",
  question: "Rückfrage",
};

/** Re-renders every `ms` and returns the current time. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// ---------- Layout ----------

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
  width: number;
  height: number;
  pos: Map<string, Box>;
  /** tree connection from the PM (or Team) down to a node */
  tree: Map<string, Seg[]>;
  /** dev ⇄ QA arcs below the cards, one lane per direction, keyed "from>to" */
  arcs: Map<string, { route: Seg[]; label: Pt; drawn: boolean }>;
  pmId?: string;
}

function layout(team: BuildAgent[], members: number): Layout {
  const pm = team.find((a) => a.role === "pm");
  const workers = team
    .filter((a) => a !== pm)
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const rowW = workers.length * NODE_W + Math.max(0, workers.length - 1) * GAP;
  const teamW = Math.max(NODE_W + 40, Math.min(rowW, 2 * NODE_W + GAP + 40));
  const teamH = TEAM_HEAD + Math.max(1, members) * MEMBER_H + 10;
  const pmTop = TOP + teamH + LEVEL_GAP;
  const rowTop = pmTop + NODE_H + LEVEL_GAP + 14;
  const width = Math.max(rowW, teamW) + 2 * GAP;
  const cx = width / 2;
  const pos: Layout["pos"] = new Map();
  pos.set(HUMAN, { x: cx, y: TOP + teamH / 2, w: teamW, h: teamH });
  if (pm) pos.set(pm.id, { x: cx, y: pmTop + NODE_H / 2, w: NODE_W + 20, h: NODE_H });
  workers.forEach((a, i) => {
    pos.set(a.id, { x: cx - rowW / 2 + NODE_W / 2 + i * (NODE_W + GAP), y: rowTop + NODE_H / 2, w: NODE_W, h: NODE_H });
  });

  const bottom = (id: string): Pt => [pos.get(id)!.x, pos.get(id)!.y + pos.get(id)!.h / 2];
  const top = (id: string): Pt => [pos.get(id)!.x, pos.get(id)!.y - pos.get(id)!.h / 2];

  const tree: Layout["tree"] = new Map();
  const parent = pm ? pm.id : HUMAN;
  if (pm) tree.set(pm.id, [{ a: bottom(HUMAN), b: top(pm.id) }]);
  const pb = bottom(parent);
  const midY = (pb[1] + rowTop) / 2;
  for (const w of workers) {
    const t = top(w.id);
    tree.set(w.id, [
      { a: pb, b: [pb[0], midY] },
      { a: [pb[0], midY], b: [t[0], midY] },
      { a: [t[0], midY], b: t },
    ]);
  }

  // Dev ⇄ QA arcs run below the cards. Every direction gets its own lane (handoff and return never share a
  // curve) and its own end points; shorter spans lie inside longer ones, so arcs and their labels never cover each other.
  const devs = workers.filter((a) => a.role === "frontend" || a.role === "backend");
  const qas = workers.filter((a) => a.role === "qa");
  const pairs: { key: string; a: Pt; b: Pt; span: number; order: number }[] = [];
  for (const q of qas)
    devs.forEach((d, i) => {
      const [dx, y] = bottom(d.id);
      const base = bottom(q.id)[0] + (i - (devs.length - 1) / 2) * 34;
      const span = Math.abs(base - dx);
      pairs.push({ key: `${d.id}>${q.id}`, a: [dx - 10, y], b: [base - 8, y], span, order: 0 });
      pairs.push({ key: `${q.id}>${d.id}`, a: [base + 8, y], b: [dx + 10, y], span, order: 1 });
    });
  pairs.sort((x, y) => x.span - y.span || x.order - y.order);
  const arcs: Layout["arcs"] = new Map();
  pairs.forEach(({ key, a, b, order }, lane) => {
    const depth = 28 + lane * LANE;
    const c = depth / 0.75; // a cubic with both handles at +c reaches its lowest point at 0.75 c
    arcs.set(key, {
      route: [{ a, b, c1: [a[0], a[1] + c], c2: [b[0], b[1] + c] }],
      label: [(a[0] + b[0]) / 2, a[1] + depth],
      drawn: order === 0,
    });
  });
  const maxDepth = pairs.length ? 28 + (pairs.length - 1) * LANE : 0;

  return { width, height: rowTop + NODE_H + maxDepth + 28, pos, tree, arcs, pmId: pm?.id };
}

/** Route a message along the drawn connections, with candidate points for its label. */
function route(l: Layout, from: string, to: string): { route: Seg[]; cands: Pt[] } | null {
  const arc = l.arcs.get(`${from}>${to}`);
  if (arc) return { route: arc.route, cands: [arc.label] };
  const back = l.arcs.get(`${to}>${from}`);
  if (back) return { route: reverse(back.route), cands: [back.label] };
  if (!l.pos.has(from) || !l.pos.has(to)) return null;
  const up = (id: string): Seg[] =>
    id === HUMAN ? [] : id === l.pmId ? reverse(l.tree.get(id)!) : [...reverse(l.tree.get(id) ?? []), ...(l.pmId ? reverse(l.tree.get(l.pmId)!) : [])];
  const down = (id: string) => reverse(up(id));
  // via the common ancestor: up from `from` to Team, then down to `to`, cutting the shared part
  const a = up(from);
  const b = down(to);
  let i = 0;
  while (i < a.length && i < b.length && a[a.length - 1 - i]!.a.join() === b[i]!.b.join() && a[a.length - 1 - i]!.b.join() === b[i]!.a.join()) i++;
  const r = offset([...a.slice(0, a.length - i), ...b.slice(i)], to === HUMAN || to === l.pmId ? 5 : -5);
  if (!r.length) return null;
  // label candidates: middles of the segments, the middle segment first
  const mid = (r.length - 1) / 2;
  const cands = r
    .map((s, k) => ({ k, p: [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2] as Pt, len: Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]) }))
    .filter((s) => s.len > 20)
    .sort((x, y) => Math.abs(x.k - mid) - Math.abs(y.k - mid))
    .map((s) => s.p);
  return { route: r, cands: cands.length ? cands : [r[0]!.a] };
}

const hits = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Place labels at their candidate points, nudged up/down so none covers a node or another label. */
function placeLabels(items: { key: string; text: string; cands: Pt[] }[], l: Layout): Map<string, Pt> {
  const taken: Rect[] = [...l.pos.values()].map((b) => ({ x0: b.x - b.w / 2 - 4, y0: b.y - b.h / 2 - 4, x1: b.x + b.w / 2 + 4, y1: b.y + b.h / 2 + 4 }));
  const out = new Map<string, Pt>();
  for (const it of items) {
    const w = it.text.length * 6.8 + 24;
    const h = 22;
    let best: Pt | undefined;
    search: for (const dy of [0, 24, -24, 48, -48, 72, -72]) {
      for (const c of it.cands) {
        const x = Math.min(l.width - w / 2, Math.max(w / 2, c[0]));
        const r = { x0: x - w / 2, y0: c[1] + dy - h / 2, x1: x + w / 2, y1: c[1] + dy + h / 2 };
        if (taken.some((o) => hits(o, r))) continue;
        taken.push(r);
        best = [x, c[1] + dy];
        break search;
      }
    }
    out.set(it.key, best ?? it.cands[0]!);
  }
  return out;
}

// ---------- View ----------

/** Elements that take their own pointer input (pressing them must not pan the canvas). */
const NO_PAN = ".orch-node, button, input, a, [draggable=true]";

export function Orchestrator(props: TabProps) {
  const t = useT();
  const people = useTeam();
  const now = useNow();
  const live = useLive();
  const { team, tasks, decisions, events } = live;
  const [mode, setMode] = useState<"diagram" | "office">(() => (localStorage.getItem("orch-mode") === "office" ? "office" : "diagram"));
  const switchMode = (m: "diagram" | "office") => {
    setMode(m);
    localStorage.setItem("orch-mode", m);
  };

  const l = layout(team, people.length);
  const zp = useZoomPan(l.width, l.height, { top: 20, bottom: 20, side: 20 }, NO_PAN);

  // Messages in flight: recent agent messages plus open decisions (agent → Team) until answered.
  const flights = new Map<string, { from: string; to: string; kind: MsgKind; label: string }>();
  for (const e of events) {
    if (!isMessage(e) || now - e.at > RECENT_MS) continue;
    const from = endpoint(e.from);
    const to = endpoint(e.to!);
    const kind = msgKind(team, e);
    const key = tasks.find((x) => x.id === e.ticketId)?.key ?? "";
    flights.set(`${from}>${to}`, { from, to, kind, label: `${key} ${t(KIND_LABEL[kind])}`.trim() });
  }
  for (const d of decisions.filter((x) => !x.answer)) {
    const key = tasks.find((x) => x.id === d.ticketId)?.key ?? "";
    flights.set(`${d.agentId}>${HUMAN}`, { from: d.agentId, to: HUMAN, kind: "question", label: `${key} ${t("Rückfrage")}`.trim() });
  }
  const routed = [...flights.entries()].flatMap(([key, f]) => {
    const r = route(l, f.from, f.to);
    return r ? [{ key, f, d: toPath(r.route), cands: r.cands }] : [];
  });
  const labels = placeLabels(
    routed.map((x) => ({ key: x.key, text: x.f.label, cands: x.cands })),
    l,
  );

  const pmAgent = team.find((a) => a.id === l.pmId);
  const reviewCount = tasks.filter((x) => x.status === "review").length;
  const openQuestions = decisions.filter((d) => !d.answer).length;
  const idle = live.connected && live.iteration === 0 && live.phase !== "planning" && events.length === 0;
  const { k, x, y } = zp.view;

  const modeSwitch = (
    <div className="orch__mode segmented" role="tablist" aria-label={t("Ansicht")}>
      <button role="tab" aria-selected={mode === "diagram"} className={mode === "diagram" ? "is-on" : ""} onClick={() => switchMode("diagram")}>
        <Icon name="account_tree" size={14} /> <T k="Diagramm" />
      </button>
      <button role="tab" aria-selected={mode === "office"} className={mode === "office" ? "is-on" : ""} onClick={() => switchMode("office")}>
        <Icon name="business_center" size={14} /> <T k="Office" />
      </button>
    </div>
  );

  if (mode === "office")
    return (
      <div className="orch">
        <div className="orch__canvas">
          {modeSwitch}
          <Office {...props} />
        </div>
      </div>
    );

  return (
    <div className="orch">
      <div className="orch__canvas orch__canvas--diagram">
        <div className="orch__bar">
          {modeSwitch}
          <PhaseStrip live={live} />
          <div className="orch__zoom" role="group" aria-label={t("Zoom")}>
            <button className="icon-btn" onClick={() => zp.zoomBy(1 / 1.2)} title={t("Verkleinern")} aria-label={t("Verkleinern")}>
              −
            </button>
            <span className="orch__zoom-value" aria-live="polite">{Math.round(k * 100)} %</span>
            <button className="icon-btn" onClick={() => zp.zoomBy(1.2)} title={t("Vergrößern")} aria-label={t("Vergrößern")}>
              +
            </button>
            <button className="orch__zoom-fit" onClick={zp.fit} title={t("Ganzes Diagramm zeigen (Doppelklick)")}>
              <T k="Einpassen" />
            </button>
          </div>
        </div>
        {idle && <p className="orch__empty muted small">{t("Noch keine Aktivität. Sobald das Team startet, erscheinen hier Aufgaben und Nachrichten.")}</p>}
        <div className="orch__viewport" ref={zp.ref} {...zp.handlers}>
          <div
            className="orch__inner"
            data-zoom={k.toFixed(3)}
            style={{ width: l.width, height: l.height, transform: `translate(${x}px, ${y}px) scale(${k})` }}
          >
            <svg className="orch__svg" width={l.width} height={l.height} aria-hidden="true">
              {[...l.tree.values()].map((r, i) => (
                <path key={`t${i}`} d={toPath(r)} className="link" />
              ))}
              {[...l.arcs.values()]
                .filter((a) => a.drawn)
                .map((a, i) => (
                  <path key={`a${i}`} d={toPath(a.route)} className="link link--arc" />
                ))}
              {routed.map(({ key, f, d }) => (
                <g key={key} className={`flight flight--${f.kind}`}>
                  <path d={d} className="flight__path" />
                  {[0, 0.6].map((delay) => (
                    <circle key={delay} r={5} className="flight__dot">
                      <animateMotion dur={f.kind === "question" ? "2.6s" : "1.6s"} begin={`${delay}s`} repeatCount="indefinite" path={d} />
                    </circle>
                  ))}
                </g>
              ))}
            </svg>

            {routed.map(({ key, f }) => {
              const p = labels.get(key)!;
              return (
                <span key={`l${key}`} className={`flight-label flight-label--${f.kind}`} style={{ left: p[0], top: p[1] }}>
                  {f.label}
                </span>
              );
            })}

            <TeamNode pos={l.pos.get(HUMAN)!} reviewCount={reviewCount} openQuestions={openQuestions} />
            {team.map((a) => (
              <AgentNode key={a.id} agent={a} lead={a === pmAgent} live={live} pos={l.pos.get(a.id)!} />
            ))}
          </div>
        </div>

        <ul className="orch__legend" aria-label={t("Legende")}>
          <li><i className="lg lg--delegate" /> <T k="zuweisen" /></li>
          <li><i className="lg lg--handoff" /> <T k="Übergabe an QA" /></li>
          <li><i className="lg lg--return" /> <T k="zurück mit Testbericht" /></li>
          <li><i className="lg lg--question" /> <T k="Rückfrage / Antwort" /></li>
          <li><i className="lg lg--review" /> <T k="zur Freigabe" /></li>
        </ul>
      </div>
    </div>
  );
}

/** Current phase, iteration and what the team does at this moment, taken from the server state. */
function PhaseStrip({ live }: { live: Live }) {
  const t = useT();
  if (!live.connected) return <div className="orch__status muted small">{t("Verbindung zum Server wird aufgebaut …")}</div>;
  const working = live.team.filter((a) => a.status === "working");
  const waiting = live.team.filter((a) => a.status === "waiting");
  let line: string;
  if (live.phase === "planning") line = t("PM plant die Tickets …");
  else if (working.length > 0) line = working.map((a) => `${a.name}: ${a.step ?? t("arbeitet")}`).join(" · ");
  else if (waiting.length > 0) line = t("{names} wartet auf eine Antwort", { names: waiting.map((a) => a.name).join(", ") });
  else if (live.phase === "setup") line = t("Plan steht. Rückfragen beantworten, Tickets prüfen, dann das Team starten.");
  else if (live.phase === "review") line = t("Das Team ist fertig und wartet auf eure Prüfung.");
  else if (live.phase === "approved") line = t("Alle haben bestätigt.");
  else line = t("Das Team ist bereit.");
  return (
    <div className="orch__status small">
      <span className="badge">{live.phase ? t(PHASE_LABEL[live.phase]) : "–"}</span>
      {live.iteration > 0 && <span className="badge">{t("Runde {n}", { n: live.iteration })}</span>}
      <span className="orch__status-line">
        {(working.length > 0 || live.phase === "planning") && <span className="pulse" />} {line}
      </span>
    </div>
  );
}

/** The people of the project with presence and activity. Tickets go to agents only, so no drop target. */
function TeamNode(props: { pos: Box; reviewCount: number; openQuestions: number }) {
  const t = useT();
  const people = useTeam();
  const { pos } = props;
  const online = people.filter((m) => m.online).length;
  return (
    <div className="orch-node orch-node--team" style={{ left: pos.x - pos.w / 2, top: pos.y - pos.h / 2, width: pos.w, height: pos.h }}>
      <div className="orch-team__head">
        <strong>Team</strong>
        <span className="small muted orch-team__count">{t("{n} von {m} online", { n: online, m: people.length })}</span>
        <span className="orch-node__chips">
          {props.openQuestions > 0 && (
            <span className="badge badge--warn">
              <T k={props.openQuestions > 1 ? "{n} Rückfragen" : "{n} Rückfrage"} vars={{ n: props.openQuestions }} />
            </span>
          )}
          {props.reviewCount > 0 && (
            <span className="badge">
              <T k="{n} zur Freigabe" vars={{ n: props.reviewCount }} />
            </span>
          )}
        </span>
      </div>
      <ul className="orch-team__list">
        {people.map((m) => (
          <TeamRow key={m.id} member={m} />
        ))}
      </ul>
    </div>
  );
}

function TeamRow({ member }: { member: TeamMember }) {
  const t = useT();
  const activity = useActivity();
  const { tasks } = useLive();
  const ticket = tasks.find((x) => x.id === member.ticketId);
  return (
    <li className={`orch-member ${member.online ? "" : "is-offline"}`} data-member={member.name}>
      <PersonFace member={member} size={28} />
      <span className="orch-member__text">
        <span className="orch-member__name">
          <strong>{member.name}</strong>
          {member.me && <span className="orch-member__me">{t("du")}</span>}
        </span>
        <span className="orch-member__activity">{activity(member)}</span>
      </span>
      {ticket && (
        <span className="queue-chip" title={`${ticket.key}: ${ticket.title}`}>
          {ticket.key}
        </span>
      )}
    </li>
  );
}

function AgentNode(props: { agent: BuildAgent; lead: boolean; live: Live; pos: Box }) {
  const { agent, pos, live } = props;
  const t = useT();
  const { updateTicket } = useBuild();
  const drop = useDrop((id) => void updateTicket(id, { agentId: agent.id }), !live.locked);
  const ticket = live.tasks.find((x) => x.id === agent.ticketId);
  const asking = openDecisionOf(agent.id, live.decisions);
  const queue = live.tasks.filter((x) => x.id !== agent.ticketId && x.agentId === agent.id && x.status !== "done" && x.status !== "review");
  const planning = live.phase === "planning" && agent.role === "pm";

  return (
    <div
      className={`orch-node ${agentClass(agent)} ${props.lead ? "orch-node--lead" : ""} ${asking ? "orch-node--asking" : ""} ${drop.over ? "is-over" : ""}`}
      style={{ left: pos.x - pos.w / 2, top: pos.y - pos.h / 2, width: pos.w, height: pos.h }}
      data-agent={agent.id}
      {...drop.props}
    >
      <div className="orch-node__head">
        <AgentAvatar agent={agent} size={36} />
        <AgentName agent={agent} />
        {asking && (
          <span className="orch-node__ask" title={t("Wartet auf Antwort")}>
            ?
          </span>
        )}
      </div>
      <div className="orch-node__status">
        <StatusBadge agent={agent} />
        {props.lead && <span className="orch__tag">Orchestrator</span>}
      </div>
      <div className="orch-node__task">
        {asking ? (
          <span>{t("Wartet: {text}", { text: asking.text })}</span>
        ) : ticket ? (
          <>
            <span className="ticket__key">{ticket.key}</span> {agent.step ?? ticket.title}
          </>
        ) : planning ? (
          <span>{agent.step ?? t("PM plant die Tickets …")}</span>
        ) : agent.step ? (
          <span>{agent.step}</span>
        ) : (
          <span className="muted">{t(live.locked ? "Frei" : "Frei, Aufgabe hierher ziehen")}</span>
        )}
      </div>
      <div className="orch-node__queue">
        {queue.slice(0, 3).map((x) => (
          <span key={x.id} className="queue-chip" title={`${x.key}: ${x.title}`} {...dragTicket(x.id, !live.locked)}>
            {x.key}
          </span>
        ))}
        {queue.length > 3 && <span className="queue-chip queue-chip--more">+{queue.length - 3}</span>}
        {queue.length === 0 && <span className="small muted">{t("Keine Warteschlange")}</span>}
      </div>
    </div>
  );
}

// ---------- Communication feed (right rail) ----------

/** Messages between participants, newest first. */
export const commMessages = (events: BuildEvent[]) => events.filter(isMessage).slice(-30).reverse();

/** Small stacked avatars of the team, for messages addressed to "Team". */
function TeamFace({ team }: { team: TeamMember[] }) {
  return (
    <span className="team-face">
      {team.slice(0, 3).map((m) => (
        <PersonAvatar key={m.id} name={m.name} seed={m.seed} size={22} />
      ))}
    </span>
  );
}

export function Feed() {
  const t = useT();
  const now = useNow();
  const people = useTeam();
  const member = useMember();
  const { team, tasks, events } = useLive();
  const messages = commMessages(events);

  /** Avatar and name of one end of a message: an agent, the team, or a person by name. */
  const party = (id: string) => {
    const a = team.find((x) => x.id === id);
    if (a) return { face: <AgentAvatar agent={a} size={22} />, name: a.name };
    if (id === "team") return { face: <TeamFace team={people} />, name: "Team" };
    const m = member(id);
    if (m) return { face: <PersonFace member={m} size={22} />, name: m.name };
    const name = id === "system" ? "System" : id;
    return { face: <MeAvatar name={name} size={22} />, name };
  };

  if (!messages.length) return <p className="muted small">{t("Noch keine Nachrichten zwischen Agenten.")}</p>;
  return (
    <ul className="feed">
      {messages.map((e) => {
        const kind = msgKind(team, e);
        const key = tasks.find((x) => x.id === e.ticketId)?.key;
        const from = party(e.from);
        const to = party(e.to!);
        return (
          <li key={e.id} className={`msg msg--${kind} ${now - e.at < RECENT_MS ? "msg--new" : ""}`}>
            <div className="msg__route">
              {from.face}
              <span className="msg__name">{from.name}</span>
              <span className="msg__arrow">→</span>
              {to.face}
              <span className="msg__name">{to.name}</span>
            </div>
            <div className="msg__body">
              <span className="msg__text">
                {key && <span className="ticket__key">{key} </span>}
                {e.text}
              </span>
              <span className="msg__time">{timeOf(e.at)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Left: task pool ----------

export function TaskPool({ onOpen }: { onOpen: (t: BuildTask) => void }) {
  const t = useT();
  const { tasks, team, locked } = useLive();
  const { updateTicket } = useBuild();
  // Dropping a ticket back into the pool unassigns it.
  const drop = useDrop((id) => void updateTicket(id, { agentId: null, status: "backlog" }), !locked);
  const backlog = tasks.filter((x) => x.status === "backlog").sort(byPriority);
  const free = backlog.filter((x) => !x.agentId);
  const queued = backlog.filter((x) => x.agentId);

  const card = (x: BuildTask) => {
    const agent = team.find((a) => a.id === x.agentId);
    return (
      <div key={x.id} className="pool-card" {...dragTicket(x.id, !locked)} onClick={() => onOpen(x)}>
        <div className="row">
          <span className="ticket__key">{x.key}</span>
          <span className="ticket__role" style={{ color: ROLES[x.role].color }}>
            <T k={ROLES[x.role].label} />
          </span>
          <span className={`badge badge--xs ${x.priority === "hoch" ? "badge--danger" : x.priority === "mittel" ? "badge--warn" : ""}`}>
            <T k={x.priority} />
          </span>
          {agent && <AgentAvatar agent={agent} size={18} className="pool-card__who" />}
        </div>
        <div className="pool-card__title">{x.title || t("Ohne Titel")}</div>
      </div>
    );
  };

  return (
    <div className={`pool ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <h3 className="board__heading">
        <T k="Aufgaben-Pool" />
      </h3>
      <p className="small muted pool__hint">
        <Icon name="ads_click" size={13} /> {t(locked ? LOCK_REASON : "Auf einen Agenten ziehen, um zuzuweisen. Zurückziehen hebt die Zuweisung auf.")}
      </p>
      <h4 className="pool__group">
        <T k="Nicht zugewiesen ({n})" vars={{ n: free.length }} />
      </h4>
      {free.length === 0 && <p className="small muted">{t(tasks.length === 0 ? "Noch keine Tickets." : "Alles verteilt.")}</p>}
      {free.map(card)}
      <h4 className="pool__group">
        <T k="Zugewiesen, wartet ({n})" vars={{ n: queued.length }} />
      </h4>
      {queued.map(card)}
    </div>
  );
}
