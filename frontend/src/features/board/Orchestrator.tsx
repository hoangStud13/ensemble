// Orchestrator view: the agent hierarchy (Team → PM → Frontend/Backend/QA) with what each agent does right now
// and the messages between agents as they appear in the server's event log. Nothing here is simulated.
import { useEffect, useRef, useState } from "react";
import { AgentAvatar, MeAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { useBuild } from "../../lib/build";
import { ROLES, ROLE_ORDER } from "../../lib/roles";
import type { BuildAgent, BuildEvent, BuildTask } from "../../../../shared/build";
import type { TabProps } from "../../pages/WorkspacePage";
import { AgentName } from "./AgentName";
import { StatusBadge } from "./BoardView";
import { dragTicket, useDrop } from "./dnd";
import { Office } from "../office/Office";
import {
  LOCK_REASON,
  PHASE_LABEL,
  agentClass,
  byPriority,
  openDecisionOf,
  timeOf,
  endpoint,
  isMessage,
  msgKind,
  useLive,
  type Live,
  type MsgKind,
} from "./live";
import "./orchestrator.css";

const HUMAN = "human";
/** How long a message keeps travelling along its connection */
const RECENT_MS = 9_000;

const NODE_W = 220;
const NODE_H = 156;
const TEAM_H = 78;
const GAP = 28;
const TOP = 20;
const PM_TOP = TOP + TEAM_H + 54;
const ROW_TOP = PM_TOP + NODE_H + 74;

type Pt = [number, number];
/** A route is a list of segments; a segment with c1/c2 is a cubic curve, otherwise a straight line. */
interface Seg {
  a: Pt;
  b: Pt;
  c1?: Pt;
  c2?: Pt;
}

const reverse = (r: Seg[]): Seg[] => [...r].reverse().map((s) => ({ a: s.b, b: s.a, c1: s.c2, c2: s.c1 }));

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
  review: "an Team",
  answer: "Antwort",
  question: "Rückfrage",
};

// ---------- Layout ----------

interface Layout {
  width: number;
  height: number;
  pos: Map<string, { x: number; y: number; w: number; h: number }>;
  /** tree connection from the PM (or Team) down to a node */
  tree: Map<string, Seg[]>;
  /** handoff arc from a developer to a QA agent, keyed "dev>qa" */
  arcs: Map<string, { route: Seg[]; label: Pt }>;
  pmId?: string;
}

function layout(team: BuildAgent[], containerW: number): Layout {
  const pm = team.find((a) => a.role === "pm");
  const workers = team
    .filter((a) => a !== pm)
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const rowW = workers.length * NODE_W + Math.max(0, workers.length - 1) * GAP;
  const width = Math.max(containerW, rowW + 2 * GAP);
  const cx = width / 2;
  const pos: Layout["pos"] = new Map();
  pos.set(HUMAN, { x: cx, y: TOP + TEAM_H / 2, w: NODE_W, h: TEAM_H });
  if (pm) pos.set(pm.id, { x: cx, y: PM_TOP + NODE_H / 2, w: NODE_W + 20, h: NODE_H });
  workers.forEach((a, i) => {
    pos.set(a.id, { x: cx - rowW / 2 + NODE_W / 2 + i * (NODE_W + GAP), y: ROW_TOP + NODE_H / 2, w: NODE_W, h: NODE_H });
  });

  const bottom = (id: string): Pt => [pos.get(id)!.x, pos.get(id)!.y + pos.get(id)!.h / 2];
  const top = (id: string): Pt => [pos.get(id)!.x, pos.get(id)!.y - pos.get(id)!.h / 2];

  const tree: Layout["tree"] = new Map();
  const parent = pm ? pm.id : HUMAN;
  if (pm) tree.set(pm.id, [{ a: bottom(HUMAN), b: top(pm.id) }]);
  const pb = bottom(parent);
  const midY = (pb[1] + ROW_TOP) / 2;
  for (const w of workers) {
    const t = top(w.id);
    tree.set(w.id, [
      { a: pb, b: [pb[0], midY] },
      { a: [pb[0], midY], b: [t[0], midY] },
      { a: [t[0], midY], b: t },
    ]);
  }

  // Handoff arcs run below the cards, nested by span so they never lie on top of each other.
  const arcs: Layout["arcs"] = new Map();
  const devs = workers.filter((a) => a.role === "frontend" || a.role === "backend");
  const qas = workers.filter((a) => a.role === "qa");
  let maxDepth = 0;
  for (const q of qas) {
    devs.forEach((d, i) => {
      const a = bottom(d.id);
      const qb = bottom(q.id);
      const b: Pt = [qb[0] + (i - (devs.length - 1) / 2) * 16, qb[1]];
      const depth = 34 + Math.abs(b[0] - a[0]) * 0.16;
      maxDepth = Math.max(maxDepth, depth);
      const route: Seg[] = [{ a, b, c1: [a[0], a[1] + depth], c2: [b[0], b[1] + depth] }];
      arcs.set(`${d.id}>${q.id}`, { route, label: [(a[0] + b[0]) / 2, a[1] + depth * 0.75] });
    });
  }

  return { width, height: ROW_TOP + NODE_H + maxDepth + 40, pos, tree, arcs, pmId: pm?.id };
}

/** Route a message from one participant to another along the drawn connections. */
function route(l: Layout, from: string, to: string): { route: Seg[]; label: Pt } | null {
  const arc = l.arcs.get(`${from}>${to}`) ?? l.arcs.get(`${to}>${from}`);
  if (arc) return { route: l.arcs.has(`${from}>${to}`) ? arc.route : reverse(arc.route), label: arc.label };
  const up = (id: string): Seg[] => (id === HUMAN ? [] : id === l.pmId ? reverse(l.tree.get(id)!) : [...reverse(l.tree.get(id) ?? []), ...(l.pmId ? reverse(l.tree.get(l.pmId)!) : [])]);
  const down = (id: string) => reverse(up(id));
  if (!l.pos.has(from) || !l.pos.has(to)) return null;
  // via the common ancestor: up from `from` to Team, then down to `to`, cutting the shared part
  const a = up(from);
  const b = down(to);
  let i = 0;
  while (i < a.length && i < b.length && a[a.length - 1 - i]!.a.join() === b[i]!.b.join() && a[a.length - 1 - i]!.b.join() === b[i]!.a.join()) i++;
  const r = [...a.slice(0, a.length - i), ...b.slice(i)];
  if (!r.length) return null;
  const mid = r[Math.floor(r.length / 2)]!;
  return { route: r, label: [(mid.a[0] + mid.b[0]) / 2, (mid.a[1] + mid.b[1]) / 2] };
}

// ---------- View ----------

export function Orchestrator({ me }: TabProps) {
  const box = useRef<HTMLDivElement>(null);
  const live = useLive();
  const { state } = useBuild();
  const { team, tasks, decisions, events } = live;
  const [containerW, setContainerW] = useState(900);
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<"diagram" | "office">(() => (localStorage.getItem("orch-mode") === "office" ? "office" : "diagram"));
  const switchMode = (m: "diagram" | "office") => {
    setMode(m);
    localStorage.setItem("orch-mode", m);
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setContainerW(el.clientWidth));
    ro.observe(el);
    // Only needed to let message animations expire.
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      ro.disconnect();
      clearInterval(t);
    };
  }, []);

  const l = layout(team, containerW);
  // Shrink the whole diagram when the agents do not fit next to each other (never below 60 %).
  const scale = Math.max(0.6, Math.min(1, containerW / l.width));

  // Messages in flight: recent agent messages plus open decisions (agent → Team) until answered.
  const flights = new Map<string, { from: string; to: string; kind: MsgKind; label: string }>();
  for (const e of events) {
    if (!isMessage(e) || now - e.at > RECENT_MS) continue;
    const from = endpoint(e.from);
    const to = endpoint(e.to!);
    if (!l.pos.has(from) || !l.pos.has(to)) continue;
    const kind = msgKind(team, e);
    const key = tasks.find((t) => t.id === e.ticketId)?.key ?? "";
    flights.set(`${from}>${to}`, { from, to, kind, label: `${key} ${KIND_LABEL[kind]}`.trim() });
  }
  for (const d of decisions.filter((x) => !x.answer)) {
    if (!l.pos.has(d.agentId)) continue;
    const key = tasks.find((t) => t.id === d.ticketId)?.key ?? "";
    flights.set(`${d.agentId}>${HUMAN}`, { from: d.agentId, to: HUMAN, kind: "question", label: `${key} Rückfrage`.trim() });
  }

  const pmAgent = team.find((a) => a.id === l.pmId);
  const reviewCount = tasks.filter((t) => t.status === "review").length;
  const openQuestions = decisions.filter((d) => !d.answer).length;
  const idle = live.connected && live.iteration === 0 && live.phase !== "planning" && events.length === 0;

  return (
    <div className="orch">
      <div className="orch__canvas" ref={box}>
        <PhaseStrip live={live} presentCount={state?.present.length ?? 0} />
        <div className="orch__mode segmented" role="tablist" aria-label="Ansicht">
          <button className={mode === "diagram" ? "is-on" : ""} onClick={() => switchMode("diagram")}>
            <Icon name="account_tree" size={14} /> Diagramm
          </button>
          <button className={mode === "office" ? "is-on" : ""} onClick={() => switchMode("office")}>
            <Icon name="business_center" size={14} /> Office
          </button>
        </div>
        {mode === "office" ? (
          <Office me={me} />
        ) : (
          <>
            {idle && <p className="orch__empty muted small">Noch keine Aktivität. Sobald das Team startet, erscheinen hier Aufgaben und Nachrichten.</p>}
            <div className="orch__fit" style={{ width: l.width * scale, height: l.height * scale }}>
              <div className="orch__inner" style={{ width: l.width, height: l.height, transform: `scale(${scale})` }}>
                <svg className="orch__svg" width={l.width} height={l.height} aria-hidden="true">
                  {[...l.tree.values()].map((r, i) => (
                    <path key={`t${i}`} d={toPath(r)} className="link" />
                  ))}
                  {[...l.arcs.values()].map((a, i) => (
                    <path key={`a${i}`} d={toPath(a.route)} className="link link--arc" />
                  ))}
                  {[...flights.values()].map((f) => {
                    const r = route(l, f.from, f.to);
                    if (!r) return null;
                    const d = toPath(r.route);
                    return (
                      <g key={`${f.from}>${f.to}`} className={`flight flight--${f.kind}`}>
                        <path d={d} className="flight__path" />
                        {[0, 0.6].map((delay) => (
                          <circle key={delay} r={5} className="flight__dot">
                            <animateMotion dur={f.kind === "question" ? "2.6s" : "1.6s"} begin={`${delay}s`} repeatCount="indefinite" path={d} />
                          </circle>
                        ))}
                      </g>
                    );
                  })}
                </svg>

                {[...flights.values()].map((f) => {
                  const r = route(l, f.from, f.to);
                  if (!r) return null;
                  return (
                    <span key={`l${f.from}>${f.to}`} className={`flight-label flight-label--${f.kind}`} style={{ left: r.label[0], top: r.label[1] }}>
                      {f.label}
                    </span>
                  );
                })}

                <TeamNode pos={l.pos.get(HUMAN)!} me={me} reviewCount={reviewCount} openQuestions={openQuestions} others={Math.max(0, (state?.members.length ?? 1) - 1)} />
                {team.map((a) => (
                  <AgentNode key={a.id} agent={a} lead={a === pmAgent} live={live} pos={l.pos.get(a.id)!} />
                ))}
              </div>
            </div>

            <ul className="orch__legend">
              <li><i className="lg lg--delegate" /> zuweisen</li>
              <li><i className="lg lg--handoff" /> Übergabe an QA</li>
              <li><i className="lg lg--return" /> zurück mit Testbericht</li>
              <li><i className="lg lg--question" /> Rückfrage / Antwort</li>
              <li><i className="lg lg--review" /> an das Team</li>
            </ul>
          </>
        )}
      </div>

      <Feed live={live} now={now} me={me} />
    </div>
  );
}

/** Current phase, iteration and what the team does at this moment, taken from the server state. */
function PhaseStrip({ live, presentCount }: { live: Live; presentCount: number }) {
  if (!live.connected) return <div className="orch__status muted small">Verbindung zum Server wird aufgebaut …</div>;
  const working = live.team.filter((a) => a.status === "working");
  const waiting = live.team.filter((a) => a.status === "waiting");
  let line: string;
  if (live.phase === "planning") line = "PM plant die Tickets …";
  else if (working.length > 0) line = working.map((a) => `${a.name}: ${a.step ?? "arbeitet"}`).join(" · ");
  else if (waiting.length > 0) line = `${waiting.map((a) => a.name).join(", ")} wartet auf eine Antwort`;
  else if (live.phase === "setup") line = "Plan steht. Rückfragen beantworten, Tickets prüfen, dann das Team starten.";
  else if (live.phase === "review") line = "Das Team ist fertig und wartet auf eure Prüfung.";
  else if (live.phase === "approved") line = "Alle haben bestätigt.";
  else line = "Das Team ist bereit.";
  return (
    <div className="orch__status small">
      <span className="badge">{live.phase ? PHASE_LABEL[live.phase] : "–"}</span>
      {live.iteration > 0 && <span className="badge">Runde {live.iteration}</span>}
      <span className="orch__status-line">
        {(working.length > 0 || live.phase === "planning") && <span className="pulse" />} {line}
      </span>
      {presentCount > 1 && <span className="muted">{presentCount} online</span>}
    </div>
  );
}

function TeamNode(props: {
  pos: { x: number; y: number; w: number; h: number };
  me: string;
  reviewCount: number;
  openQuestions: number;
  others: number;
}) {
  const { pos } = props;
  return (
    <div className="orch-node orch-node--team" style={{ left: pos.x - pos.w / 2, top: pos.y - pos.h / 2, width: pos.w, height: pos.h }}>
      <div className="orch-node__head">
        <MeAvatar name={props.me} size={36} />
        <span className="agent-name__text">
          <strong>Team</strong>
          <span className="agent-name__role muted">
            {props.me}
            {props.others > 0 ? ` +${props.others}` : ""} · gibt frei
          </span>
        </span>
      </div>
      <div className="orch-node__chips">
        {props.openQuestions > 0 && <span className="badge badge--warn">{props.openQuestions} Rückfrage{props.openQuestions > 1 ? "n" : ""}</span>}
        {props.reviewCount > 0 && <span className="badge">{props.reviewCount} zur Freigabe</span>}
      </div>
    </div>
  );
}

function AgentNode(props: { agent: BuildAgent; lead: boolean; live: Live; pos: { x: number; y: number; w: number; h: number } }) {
  const { agent, pos, live } = props;
  const { updateTicket } = useBuild();
  const drop = useDrop((id) => void updateTicket(id, { agentId: agent.id }), !live.locked);
  const ticket = live.tasks.find((t) => t.id === agent.ticketId);
  const asking = openDecisionOf(agent.id, live.decisions);
  const queue = live.tasks.filter((t) => t.id !== agent.ticketId && t.agentId === agent.id && t.status !== "done" && t.status !== "review");
  const planning = live.phase === "planning" && agent.role === "pm";

  return (
    <div
      className={`orch-node ${agentClass(agent)} ${props.lead ? "orch-node--lead" : ""} ${asking ? "orch-node--asking" : ""} ${drop.over ? "is-over" : ""}`}
      style={{ left: pos.x - pos.w / 2, top: pos.y - pos.h / 2, width: pos.w, height: pos.h }}
      {...drop.props}
    >
      <div className="orch-node__head">
        <AgentAvatar agent={agent} size={36} />
        <AgentName agent={agent} />
        {asking && <span className="orch-node__ask" title="Wartet auf Antwort">?</span>}
      </div>
      <div className="orch-node__status">
        <StatusBadge agent={agent} />
        {props.lead && <span className="orch__tag">Orchestrator</span>}
      </div>
      <div className="orch-node__task">
        {asking ? (
          <span>Wartet: {asking.text}</span>
        ) : ticket ? (
          <>
            <span className="ticket__key">{ticket.key}</span> {agent.step ?? ticket.title}
          </>
        ) : planning ? (
          <span>{agent.step ?? "PM plant die Tickets …"}</span>
        ) : agent.step ? (
          <span>{agent.step}</span>
        ) : (
          <span className="muted">{live.locked ? "Frei" : "Frei · Aufgabe hierher ziehen"}</span>
        )}
      </div>
      <div className="orch-node__queue">
        {queue.slice(0, 3).map((t) => (
          <span key={t.id} className="queue-chip" title={`${t.key}: ${t.title}`} {...dragTicket(t.id, !live.locked)}>
            {t.key}
          </span>
        ))}
        {queue.length > 3 && <span className="queue-chip queue-chip--more">+{queue.length - 3}</span>}
        {queue.length === 0 && <span className="small muted">Keine Warteschlange</span>}
      </div>
    </div>
  );
}

// ---------- Communication feed ----------

function Feed({ live, now, me }: { live: Live; now: number; me: string }) {
  const { team, tasks } = live;
  const messages = live.events.filter(isMessage).slice(-30).reverse();
  const who = (id: string) => team.find((a) => a.id === id);

  const face = (id: string) => {
    const a = who(id);
    return a ? <AgentAvatar agent={a} size={22} /> : <MeAvatar name={id === "team" || id === "system" ? me : id} size={22} />;
  };
  const name = (id: string) => who(id)?.name ?? (id === "team" ? "Team" : id === "system" ? "System" : id);

  return (
    <aside className="orch__feed">
      <h3 className="board__heading">Kommunikation</h3>
      {messages.length === 0 && <p className="muted small">Noch keine Nachrichten zwischen Agenten.</p>}
      <ul>
        {messages.map((e) => {
          const kind = msgKind(team, e);
          const key = tasks.find((t) => t.id === e.ticketId)?.key;
          return (
            <li key={e.id} className={`msg msg--${kind} ${now - e.at < RECENT_MS ? "msg--new" : ""}`}>
              <div className="msg__route">
                {face(e.from)}
                <span className="msg__name">{name(e.from)}</span>
                <span className="msg__arrow">→</span>
                {face(e.to!)}
                <span className="msg__name">{name(e.to!)}</span>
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
    </aside>
  );
}

// ---------- Left: task pool ----------

export function TaskPool({ onOpen }: { onOpen: (t: BuildTask) => void }) {
  const { tasks, team, locked } = useLive();
  const { updateTicket } = useBuild();
  // Dropping a ticket back into the pool unassigns it.
  const drop = useDrop((id) => void updateTicket(id, { agentId: null, status: "backlog" }), !locked);
  const backlog = tasks.filter((t) => t.status === "backlog").sort(byPriority);
  const free = backlog.filter((t) => !t.agentId);
  const queued = backlog.filter((t) => t.agentId);

  const card = (t: BuildTask) => {
    const agent = team.find((a) => a.id === t.agentId);
    return (
      <div key={t.id} className="pool-card" {...dragTicket(t.id, !locked)} onClick={() => onOpen(t)}>
        <div className="row">
          <span className="ticket__key">{t.key}</span>
          <span className="ticket__role" style={{ color: ROLES[t.role].color }}>
            {ROLES[t.role].label}
          </span>
          <span className={`badge badge--xs ${t.priority === "hoch" ? "badge--danger" : t.priority === "mittel" ? "badge--warn" : ""}`}>
            {t.priority}
          </span>
          {agent && <AgentAvatar agent={agent} size={18} className="pool-card__who" />}
        </div>
        <div className="pool-card__title">{t.title || "Ohne Titel"}</div>
      </div>
    );
  };

  return (
    <div className={`pool ${drop.over ? "is-over" : ""}`} {...drop.props}>
      <h3 className="board__heading">Aufgaben-Pool</h3>
      <p className="small muted pool__hint">
        <Icon name="ads_click" size={13} /> {locked ? LOCK_REASON : "Auf einen Agenten ziehen, um zuzuweisen. Zurückziehen hebt die Zuweisung auf."}
      </p>
      <h4 className="pool__group">Nicht zugewiesen · {free.length}</h4>
      {free.length === 0 && <p className="small muted">{tasks.length === 0 ? "Noch keine Tickets." : "Alles verteilt."}</p>}
      {free.map(card)}
      <h4 className="pool__group">Zugewiesen, wartet · {queued.length}</h4>
      {queued.map(card)}
    </div>
  );
}
