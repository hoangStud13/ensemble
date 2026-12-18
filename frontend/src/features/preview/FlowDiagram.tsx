import type { CSSProperties, Ref } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { inkOn } from "../../lib/color";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import { CursorLayer } from "../cursors/CursorLayer";
import { FLOW_EDGES, FLOW_H, FLOW_NODES, FLOW_W, NODE_H, NODE_W, type NodeId } from "./flow";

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
      <svg className="flow__edges" width={FLOW_W} height={FLOW_H} aria-hidden="true">
        <defs>
          <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0 10 5 0 10z" fill="currentColor" />
          </marker>
        </defs>
        {FLOW_EDGES.map((e, i) => (
          <line key={i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} markerEnd={e.head ? "url(#flow-arrow)" : undefined} />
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
            className={`flow-node ${selected === n.id ? "flow-node--selected" : ""} ${lead ? "flow-node--peer" : ""}`}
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
            {lead && <span className="pick__peer">{here.length > 1 ? `${lead.name} +${here.length - 1}` : lead.name}</span>}
            {comments > 0 && <span className="pick__pin">{comments}</span>}
            {agents.length > 0 && (
              <div className="pick__agents">
                {agents.map((a) => (
                  <span
                    key={a.id}
                    className={`agent-tag ${a.status === "working" ? "agent-tag--working" : ""}`}
                    style={{ "--role": ROLES[a.role].color } as CSSProperties}
                    title={`${a.name}: ${a.step ?? ""}`}
                  >
                    <span className="agent-tag__dot" />
                    <b>{a.name}</b>
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <CursorLayer peers={cursors} bindCursor={bindCursor} />
    </div>
  );
}
