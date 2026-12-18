import type { ReactNode } from "react";
import { Glyph } from "./glyphs";
import {
  ACTIVITY,
  FLOW,
  FLOW_CURSORS,
  FLOW_EDGES,
  FLOW_EDGE_LABELS,
  FLOW_NODES,
  FLOW_PIN,
  FLOW_TAGS,
  PEOPLE,
  type NodeIcon,
} from "./mock";

/** Icon tile of a node: neutral, blue (service) or lime (AI). */
const ICONS: Record<NodeIcon, { tone: "neutral" | "blue" | "lime"; body: ReactNode }> = {
  browser: {
    tone: "neutral",
    body: (
      <g fill="none" strokeWidth="2">
        <circle cx="18" cy="18" r="8" />
        <path d="M10 18h16M18 10c3 3 3 13 0 16M18 10c-3 3-3 13 0 16" />
      </g>
    ),
  },
  socket: {
    tone: "blue",
    body: (
      <g fill="none" strokeWidth="2" strokeLinecap="round">
        <path d="M14 11v5M22 11v5M11 16h14v3a7 7 0 0 1-14 0zM18 26v3" />
      </g>
    ),
  },
  rooms: {
    tone: "blue",
    body: (
      <g fill="none" strokeWidth="2">
        <circle cx="14" cy="15" r="3" />
        <circle cx="23" cy="15" r="3" />
        <path d="M9 25c0-3 2-5 5-5s5 2 5 5M18 25c0-3 2-5 5-5s5 2 5 5" />
      </g>
    ),
  },
  broadcast: {
    tone: "neutral",
    body: (
      <g fill="none" strokeWidth="2" strokeLinecap="round">
        <circle cx="18" cy="18" r="2" />
        <path d="M12 12a8 8 0 0 0 0 12M24 12a8 8 0 0 1 0 12" />
      </g>
    ),
  },
  ai: { tone: "lime", body: <path d="M18 9l2 6.4L26.4 18 20 20 18 27l-2-7-6.4-2 6.4-2.6z" fill="#18181B" stroke="none" /> },
  sync: {
    tone: "neutral",
    body: (
      <g fill="none" strokeWidth="2" strokeLinejoin="round">
        <path d="M18 10l9 4.5-9 4.5-9-4.5zM9 19l9 4.5 9-4.5" />
      </g>
    ),
  },
  storage: {
    tone: "neutral",
    body: (
      <g fill="none" strokeWidth="2">
        <ellipse cx="18" cy="12" rx="7" ry="3" />
        <path d="M11 12v12c0 1.7 3 3 7 3s7-1.3 7-3V12M11 18c0 1.7 3 3 7 3s7-1.3 7-3" />
      </g>
    ),
  },
};

/** Backend view: the realtime backend as a flow of nodes, with who works on which node. */
export function BackendCanvas() {
  return (
    <>
      <div className="ws-flow-scroll">
        <div className="ws-flow" style={{ width: FLOW.width, height: FLOW.height }}>
          <svg className="ws-flow__edges" width={FLOW.width} height={FLOW.height} role="img" aria-label="Verbindungen zwischen den Nodes">
            <defs>
              {(["live", "ai"] as const).map((kind) => (
                <marker key={kind} id={`ws-arrow-${kind}`} orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible">
                  <path className={`ws-flow__head ws-flow__head--${kind}`} d="M0 0 L4 2 L0 4 Z" />
                </marker>
              ))}
            </defs>
            {FLOW_EDGES.map((e) => (
              <line
                key={e.label}
                className={`ws-flow__edge ws-flow__edge--${e.kind}`}
                x1={e.x1}
                y1={e.y1}
                x2={e.x2}
                y2={e.y2}
                markerEnd={`url(#ws-arrow-${e.kind === "ai" ? "ai" : "live"})`}
              >
                <title>{e.label}</title>
              </line>
            ))}
          </svg>

          <div className="ws-flow__title">{FLOW.title}</div>
          <div className="ws-flow__subtitle">{FLOW.subtitle}</div>

          {FLOW_NODES.map((n) => {
            const icon = ICONS[n.icon];
            return (
              <div key={n.id} className={`ws-node ${n.state ? `ws-node--${n.state}` : ""}`} style={{ left: n.left, top: n.top }}>
                <svg className={`ws-node__icon ws-node__icon--${icon.tone}`} width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
                  <rect width="36" height="36" rx="9" stroke="none" />
                  {icon.body}
                </svg>
                <span>
                  <b>{n.label}</b>
                  <br />
                  <span className={`ws-node__sub ${n.subMono ? "ws-mono" : ""}`}>{n.sub}</span>
                </span>
              </div>
            );
          })}

          {FLOW_EDGE_LABELS.map((l) => (
            <div
              key={l.text}
              className={`ws-flow__label ${l.ai ? "ws-flow__label--ai" : ""}`}
              style={{ left: l.left, top: l.top, width: l.width }}
            >
              {l.text}
            </div>
          ))}

          {FLOW_TAGS.map((t) => (
            <div
              key={t.text}
              className="ws-tag ws-tag--flow"
              style={{ left: t.left, top: t.top, background: PEOPLE[t.who].color, color: PEOPLE[t.who].ink }}
            >
              {t.text}
            </div>
          ))}

          <button
            type="button"
            className="ws-pin ws-pin--flow"
            aria-label={FLOW_PIN.label}
            style={{ left: FLOW_PIN.left, top: FLOW_PIN.top, background: PEOPLE[FLOW_PIN.who].color, color: PEOPLE[FLOW_PIN.who].ink }}
          >
            {FLOW_PIN.count}
          </button>

          <div className="ws-flow__legend">
            <span>━ live</span>
            <span>┅ geplant</span>
            <span className="ws-flow__label--ai">━ AI-Pfad</span>
          </div>

          {FLOW_CURSORS.map((c) => (
            <div key={c.who} className="ws-cursor" aria-hidden="true" style={{ left: c.left, top: c.top }}>
              <Glyph.Cursor color={PEOPLE[c.who].color} />
              <span style={{ background: PEOPLE[c.who].color, color: PEOPLE[c.who].ink }}>{PEOPLE[c.who].name}</span>
            </div>
          ))}
        </div>
      </div>

      <section className="ws-activity" aria-label="Aktivität">
        {ACTIVITY.map((a) => (
          <div key={a.id} className="ws-activity__card">
            <b className={a.deploy ? "ws-flow__label--ai" : undefined}>{a.who}</b>{" "}
            {a.before && <span className="ws-muted">{a.before} </span>}
            {a.mono && <span className="ws-mono">{a.mono} </span>}
            <span className="ws-muted">{a.text}</span>
          </div>
        ))}
      </section>
    </>
  );
}
