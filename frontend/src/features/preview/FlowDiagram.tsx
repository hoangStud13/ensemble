import type { CSSProperties, Ref } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { inkOn } from "../../lib/color";
import type { Agent } from "../../lib/types";
import { CursorLayer } from "../cursors/CursorLayer";
import { FLOW_EDGES, FLOW_H, FLOW_NODES, FLOW_W, NODE_H, NODE_W, type NodeId } from "./flow";
import { Glyph } from "./glyphs";

interface Props {
  stageRef: Ref<HTMLDivElement>;
  selected: NodeId | null;
  onSelect: (id: NodeId) => void;
  people: Partial<Record<NodeId, PeerInfo[]>>;
  badges: Partial<Record<NodeId, Agent[]>>;
  commentCount: Partial<Record<NodeId, number>>;
  cursors: PeerInfo[];
  bindCursor: (id: string, el: HTMLElement | null) => void;
}

/** Backend view: the booking flow as nodes and edges, n8n style. Nodes are `data-area` targets (F03). */
export function FlowDiagram({ stageRef, selected, onSelect, people, badges, commentCount, cursors, bindCursor }: Props) {
  return (
    <div className="flow" ref={stageRef} style={{ width: FLOW_W, height: FLOW_H }}>
      <div className="flow__title">Buchungs-Flow</div>
      <div className="flow__subtitle">Wie eine Reservierung durch die Buchungsregel läuft</div>

      <svg className="flow__edges" width={FLOW_W} height={FLOW_H} aria-hidden="true">
        <defs>
          <marker id="flow-arrow" orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible">
            <path d="M0 0 L4 2 L0 4 Z" fill="#8b8b94" />
          </marker>
        </defs>
        {FLOW_EDGES.map((e, i) => (
          <line
            key={i}
            x1={e.x1}
            y1={e.y1}
            x2={e.head ? e.x2 - 6 : e.x2}
            y2={e.y2}
            markerEnd={e.head ? "url(#flow-arrow)" : undefined}
          />
        ))}
      </svg>

      {FLOW_NODES.map((n) => {
        const here = people[n.id] ?? [];
        const lead = here[0];
        const agents = badges[n.id] ?? [];
        const comments = commentCount[n.id] ?? 0;
        return (
          <div
            key={n.id}
            data-area={n.id}
            className={`flow-node flow-node--${n.id} ${selected === n.id ? "flow-node--selected" : ""} ${
              lead ? "flow-node--peer" : ""
            }`}
            style={
              {
                left: n.left,
                top: n.top,
                width: NODE_W,
                height: NODE_H,
                ...(lead ? { "--peer": lead.color, "--peer-ink": inkOn(lead.color) } : {}),
              } as CSSProperties
            }
            onClick={() => onSelect(n.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onSelect(n.id);
            }}
          >
            <span className="flow-node__icon">
              <Icon name={n.icon} size={18} />
            </span>
            <span className="flow-node__text">
              <b>{n.label}</b>
              <span>{n.sub}</span>
            </span>
            {lead && (
              <span className="pick__peer">
                {lead.name}
                {here.length > 1 ? ` +${here.length - 1}` : " · bearbeitet"}
              </span>
            )}
            {comments > 0 && <span className="pick__pin">{comments}</span>}
            {agents.length > 0 && (
              <span className="ai-tag" title={agents.map((a) => `${a.name}: ${a.step ?? ""}`).join("\n")}>
                <Glyph.Sparkle size={12} />
                AI · {agents.map((a) => a.name).join(", ")}
              </span>
            )}
          </div>
        );
      })}

      <CursorLayer peers={cursors} bindCursor={bindCursor} />
    </div>
  );
}
