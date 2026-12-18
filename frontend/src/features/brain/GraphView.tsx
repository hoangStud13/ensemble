import { Graph, layout, type GraphLabel, type NodeLabel, type EdgeLabel } from "@dagrejs/dagre";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { PageIcon, SourceMark } from "./PageIcon";
import { NOTE_TYPES, relLabel, type NoteType, type ParsedDoc } from "./ontology";
import { useLang, useT } from "../../lib/i18n";
import { objectGraph, type ObjectNode } from "./objects";
import "./graph.css";

interface Props {
  docs: ParsedDoc[];
  /** the same wiki compiled in the other language: boxes are sized for the longer text, so switching keeps the layout */
  alt: ParsedDoc[];
  selectedId: string;
  onOpen: (docId: string) => void;
  onCreate: (title: string) => void;
}

type Objects = ReturnType<typeof objectGraph>;

function arrange({ nodes, edges }: Objects, other: Objects) {
  const g = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true });
  g.setGraph({ rankdir: "TB", nodesep: 18, ranksep: 26, edgesep: 16, marginx: 16, marginy: 14 });
  const canvas = document.createElement("canvas").getContext("2d")!;
  function width(texts: (string | undefined)[], font = "600 16px Arial") {
    canvas.font = font;
    return Math.max(0, ...texts.map(text => Math.ceil(canvas.measureText(text ?? "").width)));
  }
  const alt = new Map(other.nodes.map(n => [n.id, n]));
  for (const n of nodes) {
    const a = alt.get(n.id);
    const titleWidth = width([n.title, a?.title]);
    const detailWidth = width([n.detail, a?.detail], "14px Arial");
    const isValue = n.kind !== "page";
    const lines = Math.min(3, Math.ceil(titleWidth / 184));
    const height = isValue ? 42 : 54 + 19 * (lines - 1) + (detailWidth > 160 ? 20 : 0);
    g.setNode(n.id, { width: Math.min(244, Math.max(128, Math.max(titleWidth, detailWidth) + (isValue ? 34 : 76))), height });
  }
  edges.forEach(({ source, target, rel }, i) => {
    g.setEdge(source, target, { width: width([relLabel(rel, "de"), relLabel(rel, "en")], "14px Arial") + 16, height: 22, labelpos: "c" }, String(i));
  });
  if (nodes.length) layout(g);
  return {
    width: g.graph().width || 1, height: g.graph().height || 1,
    nodes: nodes.map(n => ({ ...n, ...g.node(n.id) })),
    edges: edges.map((e, i) => ({ ...e, ...g.edge(e.source, e.target, String(i)) })),
  };
}

const initial = { k: 1, x: 0, y: 0 };
const MIN = 0.4;
const MAX = 6;
type View = typeof initial;

/** Zoom to `k` keeping the point (x, y), relative to the canvas centre, in place. */
function zoomed(view: View, k: number, x = 0, y = 0): View {
  const next = Math.min(MAX, Math.max(MIN, k));
  return { k: next, x: x - (x - view.x) * next / view.k, y: y - (y - view.y) * next / view.k };
}

export default function GraphView({ docs, alt, selectedId, onOpen, onCreate }: Props) {
  const [tags, setTags] = useState(false);
  const [missing, setMissing] = useState(false);
  const [mentions, setMentions] = useState(false);
  // Tickets live on the board; they are in the wiki, but only drawn on request.
  const [hidden, setHidden] = useState<Set<NoteType>>(() => new Set(["ticket"]));
  const [hover, setHover] = useState<string>();
  const [menu, setMenu] = useState(false);
  const [view, setView] = useState(initial);
  const t = useT();
  const lang = useLang();
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; view: View } | null>(null);
  const diagram = useMemo(() => {
    const options = { tags, missing, mentions, hidden };
    return arrange(objectGraph(docs, options, lang), objectGraph(alt, options, lang === "de" ? "en" : "de"));
  }, [docs, alt, tags, missing, mentions, hidden, lang]);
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

  /** Pointer position relative to the canvas centre (the transform origin of the SVG). */
  function local(clientX: number, clientY: number) {
    const box = canvas.current!.getBoundingClientRect();
    return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
  }

  // Wheel, Ctrl/⌘ + wheel and trackpad pinch (a wheel event with ctrlKey) zoom to the cursor.
  // A native listener, because React's wheel listener is passive and could not stop the page zoom.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: globalThis.WheelEvent) => {
      e.preventDefault();
      const { x, y } = local(e.clientX, e.clientY);
      const factor = e.ctrlKey ? Math.exp(-e.deltaY * 0.01) : e.deltaY < 0 ? 1.12 : 1 / 1.12;
      setView(v => zoomed(v, v.k * factor, x, y));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, view };
      drag.current = null;
      return;
    }
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch {
      // synthetic pointers (tests) cannot be captured
    }
    drag.current = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = local((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      setView(zoomed(p.view, p.view.k * Math.hypot(a!.x - b!.x, a!.y - b!.y) / p.dist, mid.x, mid.y));
      return;
    }
    const d = drag.current;
    if (!d) return;
    const x = e.clientX - d.x;
    const y = e.clientY - d.y;
    if (!d.moved && Math.abs(view.x - x) + Math.abs(view.y - y) < 4) return;
    d.moved = true;
    setView({ ...view, x, y });
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) drag.current = null;
  }

  function open(n: ObjectNode) {
    if (n.page) onOpen(n.page.doc.id);
    else if (n.kind === "missing") onCreate(n.title);
  }

  return (
    <div className="graph">
      <div className="graph__toolbar" onChange={() => setView(initial)}>
        <details className="graph__filter" open={menu} onToggle={e => setMenu(e.currentTarget.open)}>
          <summary className="btn btn--sm">
            <Icon name="category" size={16}/> <T k="Objekttypen" />
            <span className="graph__count">{types.length - hidden.size}/{types.length}</span> ▾
          </summary>
          {menu && <div className="graph__menu">
            {types.map(type => (
              <label key={type}>
                <input type="checkbox" checked={!hidden.has(type)} onChange={() => {
                  const next = new Set(hidden);
                  if (next.has(type)) next.delete(type);
                  else next.add(type);
                  setHidden(next);
                }}/>
                <T k={NOTE_TYPES[type].label} />
              </label>
            ))}
          </div>}
        </details>
        <label><input type="checkbox" checked={mentions} onChange={e => setMentions(e.target.checked)} /> <T k="Alle Verweise" /></label>
        <label><input type="checkbox" checked={tags} onChange={e => setTags(e.target.checked)} /> <T k="Tags" /></label>
        <label><input type="checkbox" checked={missing} onChange={e => setMissing(e.target.checked)} /> <T k="Offene Links" /></label>
        <div className="graph__zoom" role="group" aria-label={t("Zoom")}>
          <button aria-label={t("Verkleinern")} title={t("Verkleinern")} onClick={() => setView(v => zoomed(v, v.k / 1.25))}>−</button>
          <output className="graph__level" aria-live="polite">{Math.round(view.k * 100)} %</output>
          <button aria-label={t("Vergrößern")} title={t("Vergrößern")} onClick={() => setView(v => zoomed(v, v.k * 1.25))}>+</button>
          <button className="graph__fit" onClick={() => setView(initial)} title={t("Gesamten Graphen einpassen (Doppelklick)")}>
            <Icon name="adjust" size={14} /> <T k="Einpassen" />
          </button>
        </div>
      </div>
      <div className="graph__canvas" ref={canvas}
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => setHover(undefined)}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={e => { if (!(e.target as Element).closest(".graph__object")) setView(initial); }}>
        {!diagram.nodes.length && <div className="graph__empty">{t("Keine Objekte für diese Auswahl.")}</div>}
        <svg width="100%" height="100%" viewBox={viewport}
          style={{ transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.k + ")" }}>
          <defs>
            <marker id="graph-arrow" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse">
              <path className="graph__arrow" d="M0,0 L8,4 L0,8 Z" />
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
              <text textAnchor="middle" y="4.5">{relLabel(e.rel)}</text>
            </g>
          ))}
          {diagram.nodes.map(n => {
            const source = sources.get(n.page?.doc.sourceId ?? "");
            return (
              <foreignObject key={n.id} x={n.x! - n.width / 2} y={n.y! - n.height / 2} width={n.width} height={n.height}
                opacity={!hover || related.has(n.id) ? 1 : 0.4}>
                <button className={"graph__object graph__object--" + n.kind} title={n.title + "\n" + n.detail}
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
          {t(diagram.nodes.length === 1 ? "{n} Objekt" : "{n} Objekte", { n: diagram.nodes.length })}, {t(diagram.edges.length === 1 ? "{n} Beziehung" : "{n} Beziehungen", { n: diagram.edges.length })}
          {diagram.edges.some(e => e.rel === "verlinkt" || e.rel === "erwähnt") && t(". Gestrichelt: Verweis")}
          {t(". Zoomen: Mausrad oder Pinch, Doppelklick passt ein")}
        </div>
      </div>
    </div>
  );
}
