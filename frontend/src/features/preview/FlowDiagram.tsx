import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type Ref } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { inkOn } from "../../lib/color";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import { CursorLayer } from "../cursors/CursorLayer";
import { useT } from "../../lib/i18n";
import { FLOW_EDGES, FLOW_H, FLOW_W, NODE_H, NODE_W, flowNodes, type NodeId } from "./flow";

/** Space around the diagram when it is fitted into the viewport, px. */
const FIT_PADDING = 32;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.5;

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

/** Pan (x, y in px) and zoom (k) of the diagram inside its viewport. */
interface Camera {
  x: number;
  y: number;
  k: number;
}

const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** Zooms to `k` while keeping the viewport point (px, py) in place. */
function zoomAt(c: Camera, k: number, px: number, py: number): Camera {
  const next = clampZoom(k);
  return { k: next, x: px - ((px - c.x) * next) / c.k, y: py - ((py - c.y) * next) / c.k };
}

/**
 * Backend view: the booking flow as nodes and edges, n8n style. Nodes are `data-area` targets (F03).
 * Zoom with Ctrl + mouse wheel, pinch or the buttons; drag the background to pan; double-click fits.
 */
export function FlowDiagram({ stageRef, selected, onSelect, people, badges, commentCount, cursors, bindCursor }: Props) {
  const t = useT();
  const viewport = useRef<HTMLDivElement | null>(null);
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, k: 1 });
  /** Set once the user zoomed or panned: from then on resizing no longer refits. */
  const moved = useRef(false);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  const fit = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const k = clampZoom(Math.min(1.2, (w - FIT_PADDING * 2) / FLOW_W, (h - FIT_PADDING * 2) / FLOW_H));
    setCam({ k, x: (w - FLOW_W * k) / 2, y: (h - FLOW_H * k) / 2 });
  }, []);

  // Fit the whole flow into the viewport, and again on resize until the user moved the camera.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    fit();
    const ro = new ResizeObserver(() => {
      if (!moved.current) fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // Wheel: Ctrl/⌘ + wheel or a trackpad pinch zooms at the pointer, a plain wheel pans.
  // Registered by hand because React's wheel listener is passive and cannot preventDefault.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      moved.current = true;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        setCam((c) => zoomAt(c, c.k * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top));
      } else {
        setCam((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (f: number) => {
    const el = viewport.current;
    if (!el) return;
    moved.current = true;
    setCam((c) => zoomAt(c, c.k * f, el.clientWidth / 2, el.clientHeight / 2));
  };

  const refit = () => {
    moved.current = false;
    fit();
  };

  // Drag on the background pans; nodes and controls keep their clicks.
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest(".flow-node, .flow-zoom")) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    moved.current = true;
    setCam((c) => ({ ...c, x: c.x + dx, y: c.y + dy }));
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  const setRef = (el: HTMLDivElement | null) => {
    if (typeof stageRef === "function") stageRef(el);
    else if (stageRef) stageRef.current = el;
  };

  return (
    <div
      className="flow-viewport"
      ref={viewport}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest(".flow-node, .flow-zoom")) refit();
      }}
    >
      <div
        className="flow"
        ref={setRef}
        style={{ width: FLOW_W, height: FLOW_H, transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})` }}
      >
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

        {flowNodes().map((n) => {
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

      <div className="flow-zoom" role="group" aria-label={t("Zoom")} title={t("Strg + Mausrad oder Pinch zoomt, Ziehen verschiebt, Doppelklick passt ein")}>
        <button aria-label={t("Verkleinern")} title={t("Verkleinern")} onClick={() => zoomBy(1 / 1.25)} disabled={cam.k <= MIN_ZOOM}>
          −
        </button>
        <output className="flow-zoom__level" aria-live="polite">
          {Math.round(cam.k * 100)} %
        </output>
        <button aria-label={t("Vergrößern")} title={t("Vergrößern")} onClick={() => zoomBy(1.25)} disabled={cam.k >= MAX_ZOOM}>
          +
        </button>
        <button className="flow-zoom__fit" onClick={refit} title={t("Gesamten Flow einpassen (Doppelklick)")}>
          <Icon name="adjust" size={14} /> <T k="Einpassen" />
        </button>
      </div>
    </div>
  );
}
