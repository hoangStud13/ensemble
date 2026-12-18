import type { ReactNode } from "react";
import { useT } from "../../lib/i18n";
import { FLOW, FLOW_EDGES, FLOW_EDGE_LABELS, FLOW_NODES, type NodeIcon } from "./mock";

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

/** Backend view: a fixed example architecture as a flow of nodes, clearly marked as an illustration. */
export function BackendCanvas() {
  const t = useT();
  return (
    <>
      <div className="ws-flow-scroll">
        <div className="ws-flow" style={{ width: FLOW.width, height: FLOW.height }}>
          <svg className="ws-flow__edges" width={FLOW.width} height={FLOW.height} role="img" aria-label={t("Verbindungen zwischen den Nodes")}>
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
                <title>{t(e.label)}</title>
              </line>
            ))}
          </svg>

          <div className="ws-flow__title">{t(FLOW.title)}</div>
          <div className="ws-flow__subtitle">{t(FLOW.subtitle)}</div>

          {FLOW_NODES.map((n) => {
            const icon = ICONS[n.icon];
            return (
              <div key={n.id} className={`ws-node ${n.state ? `ws-node--${n.state}` : ""}`} style={{ left: n.left, top: n.top }}>
                <svg className={`ws-node__icon ws-node__icon--${icon.tone}`} width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
                  <rect width="36" height="36" rx="9" stroke="none" />
                  {icon.body}
                </svg>
                <span>
                  <b>{t(n.label)}</b>
                  <br />
                  <span className={`ws-node__sub ${n.subMono ? "ws-mono" : ""}`}>{t(n.sub)}</span>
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
              {t(l.text)}
            </div>
          ))}

          <div className="ws-flow__legend">
            <span>━ {t("Datenfluss")}</span>
            <span>┅ {t("geplant (im Beispiel)")}</span>
            <span className="ws-flow__label--ai">━ {t("AI-Pfad")}</span>
          </div>
        </div>
      </div>

      <p className="ws-flow-note" role="note">
        {t("Beispiel-Architektur: eine feste Illustration, wie ein Echtzeit-Backend aussehen kann. Sie zeigt nicht den Stand dieses Projekts.")}{" "}
        {t("Was die Agenten wirklich gebaut haben, steht in der Ansicht Frontend und im Board.")}
      </p>
    </>
  );
}
