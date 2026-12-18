import { Graph, layout, type GraphLabel, type NodeLabel, type EdgeLabel } from "@dagrejs/dagre";
import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { Icon } from "../../components/Icon";
import { PageIcon, SourceMark } from "./PageIcon";
import { NOTE_TYPES, type NoteType, type ParsedDoc } from "./ontology";
import { objectGraph, type ObjectNode } from "./objects";
import "./graph.css";

interface Props {
  docs: ParsedDoc[];
  selectedId: string;
  onOpen: (docId: string) => void;
  onCreate: (title: string) => void;
}

function arrange({ nodes, edges }: ReturnType<typeof objectGraph>) {
  const g = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true });
  g.setGraph({ rankdir: "TB", nodesep: 18, ranksep: 26, edgesep: 16, marginx: 16, marginy: 14 });
  const canvas = document.createElement("canvas").getContext("2d")!;
  function width(text: string, font = "600 16px Arial") {
    canvas.font = font;
    return Math.ceil(canvas.measureText(text).width);
  }
  for (const n of nodes) {
    const w = Math.max(width(n.title), width(n.detail, "14px Arial"));
    const isValue = n.kind !== "page";
    const lines = Math.min(3, Math.ceil(width(n.title) / 184));
    const height = isValue ? 42 : 54 + 19 * (lines - 1) + (width(n.detail, "14px Arial") > 160 ? 16 : 0);
    g.setNode(n.id, { width: Math.min(244, Math.max(128, w + (isValue ? 34 : 76))), height });
  }
  edges.forEach(({ source, target, rel }, i) => {
    g.setEdge(source, target, { width: width(rel, "14px Arial") + 16, height: 22, labelpos: "c" }, String(i));
  });
  if (nodes.length) layout(g);
  return {
    width: g.graph().width || 1, height: g.graph().height || 1,
    nodes: nodes.map(n => ({ ...n, ...g.node(n.id) })),
    edges: edges.map((e, i) => ({ ...e, ...g.edge(e.source, e.target, String(i)) })),
  };
}

const initial = { k: 1, x: 0, y: 0 };

export default function GraphView({ docs, selectedId, onOpen, onCreate }: Props) {
  const [tags, setTags] = useState(false);
  const [missing, setMissing] = useState(false);
  const [mentions, setMentions] = useState(false);
  const [hidden, setHidden] = useState<Set<NoteType>>(new Set());
  const [hover, setHover] = useState<string>();
  const [view, setView] = useState(initial);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const diagram = useMemo(() => arrange(objectGraph(docs, { tags, missing, mentions, hidden })),
    [docs, tags, missing, mentions, hidden]);
  // Prevent a single object from filling the canvas when filters hide most pages.
  const width = Math.max(720, diagram.width);
  const height = Math.max(440, diagram.height);
  const viewport = [(diagram.width - width) / 2, (diagram.height - height) / 2, width, height].join(" ");
  const sources = new Map(docs.flatMap(d => d.source ? [[d.source.id, d.source] as const] : []));
  const types = [...new Set(docs.filter(d => !d.source || mentions).map(d => d.type))];
  const related = new Set([hover]);
  for (const e of diagram.edges) {
    if (hover === e.source || hover === e.target) {
      related.add(e.source);
      related.add(e.target);
    }
  }

  function zoom(k: number, x = 0, y = 0) {
    const next = Math.min(5, Math.max(0.5, k));
    setView({ k: next, x: x - (x - view.x) * next / view.k, y: y - (y - view.y) * next / view.k });
  }

  function wheel(e: WheelEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    zoom(view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2);
  }

  function pan(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const x = e.clientX - d.x;
    const y = e.clientY - d.y;
    if (!d.moved && Math.abs(view.x - x) + Math.abs(view.y - y) < 4) return;
    d.moved = true;
    setView({ ...view, x, y });
  }

  function open(n: ObjectNode) {
    if (n.page) onOpen(n.page.doc.id);
    else if (n.kind === "missing") onCreate(n.title);
  }

  return (
    <div className="graph">
      <div className="graph__toolbar" onChange={() => setView(initial)}>
        <details className="graph__filter">
          <summary className="btn btn--sm"><Icon name="category" size={16}/> Objekttypen {hidden.size ? "(" + (types.length - hidden.size) + ")" : ""} ▾</summary>
          <div className="graph__menu">
            {types.map(t => (
              <label key={t}>
                <input type="checkbox" checked={!hidden.has(t)} onChange={() => {
                  const next = new Set(hidden);
                  if (next.has(t)) next.delete(t);
                  else next.add(t);
                  setHidden(next);
                }}/>
                {NOTE_TYPES[t].label}
              </label>
            ))}
          </div>
        </details>
        <label><input type="checkbox" checked={mentions} onChange={e => setMentions(e.target.checked)} /> Alle Verweise</label>
        <label><input type="checkbox" checked={tags} onChange={e => setTags(e.target.checked)} /> Tags</label>
        <label><input type="checkbox" checked={missing} onChange={e => setMissing(e.target.checked)} /> Offene Links</label>
        <div className="graph__zoom">
          <button aria-label="Verkleinern" onClick={() => zoom(view.k / 1.25)}>−</button>
          <button onClick={() => setView(initial)} title="Gesamten Graphen einpassen">{Math.round(view.k * 100)} %</button>
          <button aria-label="Vergrößern" onClick={() => zoom(view.k * 1.25)}>+</button>
        </div>
      </div>
      <div className="graph__canvas" onWheel={wheel}
        onPointerDown={e => {
          if (e.button !== 0) return;
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
        }}
        onPointerMove={pan}
        onPointerLeave={() => setHover(undefined)}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}>
        {!diagram.nodes.length && <div className="graph__empty">Keine Objekte für diese Auswahl.</div>}
        <svg width="100%" height="100%" viewBox={viewport}
          style={{ transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.k + ")" }}>
          <defs>
            <marker id="graph-arrow" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,0 L8,4 L0,8 Z" fill="#cbd6e5" />
            </marker>
          </defs>
          {diagram.edges.map((e, i) => (
            <path key={i} className="graph__edge" markerEnd="url(#graph-arrow)"
              opacity={!hover || hover === e.source || hover === e.target ? 1 : 0.18}
              strokeDasharray={e.rel === "erwähnt" || e.rel === "verlinkt" ? "5 4" : undefined}
              d={"M" + e.points!.map(p => p.x + "," + p.y).join(" L")} />
          ))}
          {diagram.edges.map((e, i) => (
            <g key={i} className="graph__predicate" transform={"translate(" + e.x + "," + e.y + ")"}
              opacity={!hover || hover === e.source || hover === e.target ? 1 : 0.25}>
              <rect x={-e.width! / 2} y="-11" width={e.width} height="22" rx="6" />
              <text textAnchor="middle" y="4.5">{e.rel}</text>
            </g>
          ))}
          {diagram.nodes.map(n => {
            const source = sources.get(n.page?.doc.sourceId ?? "");
            return (
              <foreignObject key={n.id} x={n.x! - n.width / 2} y={n.y! - n.height / 2} width={n.width} height={n.height}
                opacity={!hover || related.has(n.id) ? 1 : 0.4}>
                <button className={"graph__object graph__object--" + n.kind} title={n.title + " · " + n.detail}
                  aria-current={n.id === selectedId} disabled={n.kind === "tag"}
                  onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(undefined)}
                  onPointerUp={e => { if (drag.current && !drag.current.moved && e.button === 0) open(n); }}
                  onClick={e => { if (e.detail === 0) open(n); }}>
                  {n.kind === "page" && n.page && <PageIcon page={n.page} size={22} />}
                  <span>
                    <strong>{n.title}</strong>
                    {n.kind !== "value" && <small>{source && <SourceMark source={source} size={13} />}{n.detail}</small>}
                  </span>
                </button>
              </foreignObject>
            );
          })}
        </svg>
        <div className="graph__hint">
          {diagram.nodes.length} {diagram.nodes.length === 1 ? "Objekt" : "Objekte"} · {diagram.edges.length} {diagram.edges.length === 1 ? "Beziehung" : "Beziehungen"}
          {diagram.edges.some(e => e.rel === "verlinkt" || e.rel === "erwähnt") && " · Gestrichelt = Verweis"}
        </div>
      </div>
    </div>
  );
}
