// Orchestrator view: agent hierarchy (Menschen → PM → Frontend/Backend → QA) and who talks to whom right now.
import { Icon } from "../../components/Icon";
import { ROLES } from "../../lib/roles";
import type { Agent, Project } from "../../lib/types";
import { StatusBadge } from "./BoardView";
import "./orchestrator.css";

const HUMAN = "human";
/** How long a message keeps its edge animated */
const RECENT_MS = 10_000;

type EdgeKind = "delegate" | "handoff" | "return" | "question" | "answer" | "goal";

interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
  label: string;
  active: boolean;
  text?: string;
}

interface Pos {
  x: number;
  y: number;
}

/** Spread n nodes evenly on a row. */
function row(ids: string[], y: number, pos: Map<string, Pos>) {
  ids.forEach((id, i) => pos.set(id, { x: ((i + 1) / (ids.length + 1)) * 100, y }));
}

/** Messages look like "A → B: text" in the log. Resolve both names to node ids. */
function parseMessage(p: Project, text: string): { from: string; to: string; rest: string } | null {
  const m = /^(.+?) → (.+?): (.*)$/.exec(text);
  if (!m) return null;
  const resolve = (name: string) =>
    p.agents.find((a) => a.name === name)?.id ??
    (name === "QA" ? p.agents.find((a) => a.role === "qa")?.id : undefined) ??
    HUMAN;
  return { from: resolve(m[1]!), to: resolve(m[2]!), rest: m[3]! };
}

function buildEdges(p: Project, now: number): Edge[] {
  const pm = p.agents.filter((a) => a.role === "pm");
  const devs = p.agents.filter((a) => a.role === "frontend" || a.role === "backend");
  const qas = p.agents.filter((a) => a.role === "qa");
  const edges: Edge[] = [];
  const add = (from: string, to: string, kind: EdgeKind, label: string) => edges.push({ from, to, kind, label, active: false });

  pm.forEach((m) => add(HUMAN, m.id, "goal", "Ziele & Freigaben"));
  pm.forEach((m) => [...devs, ...qas].forEach((a) => add(m.id, a.id, "delegate", "delegiert")));
  devs.forEach((d) => qas.forEach((q) => add(d.id, q.id, "handoff", "übergibt")));
  devs.forEach((d) => qas.forEach((q) => add(q.id, d.id, "return", "gibt zurück")));

  // Recent log messages light up their edge.
  for (const e of p.log) {
    if (now - e.at > RECENT_MS) continue;
    const msg = parseMessage(p, e.text);
    const edge = msg && edges.find((x) => x.from === msg.from && x.to === msg.to);
    if (edge) {
      edge.active = true;
      edge.text = msg.rest;
    }
  }
  // An agent currently working on a ticket keeps its delegation edge lit.
  for (const a of [...devs, ...qas]) {
    const edge = edges.find((x) => x.kind === "delegate" && x.to === a.id);
    if (edge && a.status === "working" && !edge.active) edge.active = true;
  }
  // Questions go up to the humans; fresh answers come back down.
  for (const q of p.questions) {
    if (!q.answer) edges.push({ from: q.agentId, to: HUMAN, kind: "question", label: "Rückfrage", active: true, text: q.text });
    else if (now - q.answer.at < RECENT_MS)
      edges.push({ from: HUMAN, to: q.agentId, kind: "answer", label: "Antwort", active: true, text: q.answer.option });
  }
  return edges;
}

export function Orchestrator({ project, me }: { project: Project; me: string }) {
  const now = Date.now();
  const pos = new Map<string, Pos>();
  row([HUMAN], 9, pos);
  row(project.agents.filter((a) => a.role === "pm").map((a) => a.id), 32, pos);
  row(project.agents.filter((a) => a.role === "frontend" || a.role === "backend").map((a) => a.id), 60, pos);
  row(project.agents.filter((a) => a.role === "qa").map((a) => a.id), 88, pos);

  const edges = buildEdges(project, now).filter((e) => pos.has(e.from) && pos.has(e.to));
  const hasReverse = (e: Edge) => edges.some((x) => x.from === e.to && x.to === e.from);
  const openQuestions = project.questions.filter((q) => !q.answer).length;

  const messages = project.log
    .filter((e) => parseMessage(project, e.text) || e.kind === "antwort" || e.kind === "zuweisung")
    .slice(-14)
    .reverse();

  return (
    <div className="orch">
      <div className="orch__canvas">
        <svg className="orch__edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {edges.map((e, i) => {
            const a = pos.get(e.from)!;
            const b = pos.get(e.to)!;
            // Two edges between the same nodes in opposite directions are drawn side by side.
            const dx = hasReverse(e) ? (e.from < e.to ? -1.2 : 1.2) : 0;
            return (
              <line
                key={i}
                x1={a.x + dx}
                y1={a.y}
                x2={b.x + dx}
                y2={b.y}
                className={`edge edge--${e.kind} ${e.active ? "is-active" : ""}`}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>

        {edges
          .filter((e) => e.active && e.text)
          .map((e, i) => {
            const a = pos.get(e.from)!;
            const b = pos.get(e.to)!;
            return (
              <div
                key={i}
                className={`edge-label edge-label--${e.kind}`}
                style={{ left: `${(a.x + b.x) / 2}%`, top: `${(a.y + b.y) / 2}%` }}
                title={e.text}
              >
                <strong>{e.label}</strong> {e.text}
              </div>
            );
          })}

        <div className="orch__node orch__node--human" style={{ left: `${pos.get(HUMAN)!.x}%`, top: `${pos.get(HUMAN)!.y}%` }}>
          <div className="row">
            <span className="role-dot orch__human-dot">
              <Icon name="badge" size={13} />
            </span>
            <strong>Team</strong>
            {openQuestions > 0 && <span className="badge badge--warn">{openQuestions} Rückfrage{openQuestions > 1 ? "n" : ""}</span>}
          </div>
          <span className="muted small">{me} · beantwortet Rückfragen, gibt frei</span>
        </div>

        {project.agents.map((a) => (
          <AgentNode key={a.id} agent={a} project={project} pos={pos.get(a.id)!} />
        ))}

        <ul className="orch__legend">
          <li><i className="lg lg--delegate" /> delegiert</li>
          <li><i className="lg lg--handoff" /> Übergabe an QA</li>
          <li><i className="lg lg--return" /> Rückgabe mit Testbericht</li>
          <li><i className="lg lg--question" /> Rückfrage / Antwort</li>
        </ul>
      </div>

      <aside className="orch__feed">
        <h3 className="board__heading">Kommunikation</h3>
        {messages.length === 0 && <p className="muted small">Noch keine Nachrichten zwischen Agenten.</p>}
        <ul>
          {messages.map((e) => {
            const msg = parseMessage(project, e.text);
            const from = project.agents.find((a) => a.id === msg?.from);
            return (
              <li key={e.id} className={`msg ${now - e.at < RECENT_MS ? "msg--new" : ""}`}>
                <span className="msg__dot" style={{ background: from ? ROLES[from.role].color : "var(--accent)" }} />
                <div>
                  <div className="msg__text">{e.text}</div>
                  <div className="muted small">{new Date(e.at).toLocaleTimeString("de-AT")}</div>
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}

function AgentNode({ agent, project, pos }: { agent: Agent; project: Project; pos: Pos }) {
  const role = ROLES[agent.role];
  const ticket = project.tickets.find((t) => t.id === agent.ticketId);
  const assigned = project.tickets.filter(
    (t) => t.assignee?.kind === "agent" && t.assignee.id === agent.id && t.status !== "done",
  ).length;

  return (
    <div
      className={`orch__node agent--${agent.status} ${agent.role === "pm" ? "orch__node--lead" : ""}`}
      style={{ left: `${pos.x}%`, top: `${pos.y}%`, borderTopColor: role.color }}
    >
      <div className="row">
        <span className="role-dot" style={{ background: role.color }}>
          <Icon name={role.icon} size={13} />
        </span>
        <strong className="orch__name">{agent.name}</strong>
        <StatusBadge agent={agent} />
      </div>
      {agent.role === "pm" && <span className="orch__tag">Orchestrator</span>}
      <div className="orch__task">
        {ticket ? (
          <>
            <span className="ticket__key">{ticket.key}</span> {ticket.title}
          </>
        ) : (
          <span className="muted">Keine Aufgabe</span>
        )}
      </div>
      {agent.step && <div className="orch__step">{agent.step}</div>}
      <div className="muted small">{assigned} offene Ticket{assigned === 1 ? "" : "s"}</div>
    </div>
  );
}
