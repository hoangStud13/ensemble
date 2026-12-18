import { useRef, useState } from "react";
import type { View } from "../../../../shared/protocol";
import { ROLES } from "../../lib/roles";
import { logEntry } from "../../lib/store";
import type { Agent, Role } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { CursorLayer } from "../cursors/CursorLayer";
import { usePresence } from "../presence/usePresence";
import { BookingDemo, ELEMENT_LABEL, type ElementId, type PickHandlers } from "./BookingDemo";
import { FLOW_NODES, ROLE_NODE, type NodeId } from "./flow";
import { FlowDiagram } from "./FlowDiagram";
import { Glyph } from "./glyphs";
import { Inspector, type AiMessage, type InspectorTab, type Selection } from "./Inspector";
import { ROLE_ELEMENT, clock } from "./labels";
import { PointSpeakPopover } from "./PointSpeakPopover";
import { PresenceMenu } from "./PresenceMenu";
import { PreviewNav } from "./PreviewNav";
import { userTicket } from "./ticket";
import "./preview.css";

const PAGE_URL = "bistro-wien.at/reservieren";
const DEVICE_WIDTH = { desktop: 880, mobile: 390 } as const;

/** Groups items by the area they are on. */
function byArea<T>(items: T[], area: (item: T) => string | null | undefined): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const item of items) {
    const a = area(item);
    if (a) (out[a] ??= []).push(item);
  }
  return out;
}

/**
 * Preview tab, built after the workspace design in a light theme: a Figma-like canvas for the
 * page (frontend) and an n8n-like flow for the logic (backend). Everyone in the room sees each
 * other's cursors, what they point at and their comments (F03); agents show where they work
 * (F05); Point & Speak (F08) and Abnahme (F09).
 */
export function PreviewView({ project, update, me }: TabProps) {
  const [view, setView] = useState<View>("frontend");
  const presence = usePresence({ roomId: `project-${project.id}`, name: me, view });
  const { peers, comments, bindCursor, stageRef, canvasRef, sendComment, status } = presence;

  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("auswahl");
  const [selectedEl, setSelectedEl] = useState<ElementId>("guests");
  const [selectedNode, setSelectedNode] = useState<NodeId>("rule");
  const [pointMode, setPointMode] = useState(false);
  const [popover, setPopover] = useState<{ id: ElementId; top: number; left: number } | null>(null);
  const [created, setCreated] = useState("");
  const [copied, setCopied] = useState(false);
  const [aiLog, setAiLog] = useState<Record<string, AiMessage[]>>({});
  const commentRef = useRef<HTMLInputElement>(null);
  const aiRef = useRef<HTMLInputElement>(null);

  const sameView = peers.filter((p) => p.view === view);
  const peopleByArea = byArea(sameView, (p) => p.area);
  const commentsHere = comments.filter((c) => c.view === view);
  const commentsByArea = byArea(commentsHere, (c) => c.area);
  const commentCount = Object.fromEntries(Object.entries(commentsByArea).map(([k, v]) => [k, v.length]));

  const active = project.agents.filter((a) => a.status === "working" || a.status === "waiting");
  const elementAgents = byArea<Agent>(active, (a) => ROLE_ELEMENT[a.role]);
  const nodeAgents = byArea<Agent>(active, (a) => ROLE_NODE[a.role]);

  const area = view === "frontend" ? selectedEl : selectedNode;
  const node = FLOW_NODES.find((n) => n.id === selectedNode)!;
  const selection: Selection =
    view === "frontend"
      ? { area, label: ELEMENT_LABEL[selectedEl], sub: null, details: [] }
      : { area, label: node.label, sub: node.sub, details: node.details };
  const aiKey = `${view}:${area}`;

  const switchView = (next: View) => {
    setView(next);
    setPointMode(false);
    setPopover(null);
  };

  const select = (id: string) => {
    if (view === "frontend") setSelectedEl(id as ElementId);
    else setSelectedNode(id as NodeId);
    setTab("auswahl");
  };

  const focusInput = (ref: typeof commentRef) => {
    setPlaying(false);
    setTab("auswahl");
    requestAnimationFrame(() => ref.current?.focus());
  };

  const addTicket = (title: string, description: string, how: string) => {
    const role: Role = view === "backend" ? "backend" : "frontend";
    const t = { ...userTicket(project, title, description), role };
    update((p) => ({
      ...p,
      tickets: [...p.tickets, t],
      log: [...p.log, logEntry(me, `${me} hat ${t.key} ${how} an den ${ROLES[role].label}-Agenten geschickt`, "zuweisung")],
    }));
    return { key: t.key, agent: `${ROLES[role].label}-Agenten` };
  };

  const askAi = (wish: string) => {
    const { key, agent } = addTicket(
      `${selection.label}: ${wish.slice(0, 60)}`,
      `Aus der Vorschau (${view === "frontend" ? PAGE_URL : "Buchungs-Flow"}).\n\nElement: ${selection.label}\nWunsch: ${wish}`,
      "per AI-Assistent",
    );
    const now = Date.now();
    setAiLog((log) => ({
      ...log,
      [aiKey]: [
        ...(log[aiKey] ?? []),
        { id: `${now}-me`, from: "me", text: wish },
        {
          id: `${now}-ai`,
          from: "ai",
          text: `Ticket ${key} für den ${agent} liegt im Backlog.\nDie fertige Änderung gibt ein Mensch unter „Abnahme“ frei.`,
        },
      ],
    }));
  };

  const createFromPoint = (wish: string) => {
    if (!popover) return;
    const label = ELEMENT_LABEL[popover.id];
    const { key } = addTicket(
      `${label}: ${wish.slice(0, 60)}`,
      `Point & Speak in der Vorschau (${PAGE_URL}).\n\nElement: ${label}\nWunsch: ${wish}`,
      "per Point & Speak",
    );
    setPopover(null);
    setCreated(key);
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Link kopieren:", window.location.href);
    }
  };

  const h: PickHandlers = {
    pointMode,
    selected: playing ? null : (popover?.id ?? selectedEl),
    badges: elementAgents,
    people: peopleByArea,
    commentCount,
    onSelect: select,
    onPick: (id, el) => {
      const stage = stageRef.current!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left - stage.left, stage.width - 336));
      setSelectedEl(id);
      setPopover({ id, top: r.bottom - stage.top + 8, left });
      setCreated("");
    },
  };

  const feed = [...project.log].sort((a, b) => b.at - a.at).slice(0, 3);
  const showNav = view === "frontend" && !playing;

  return (
    <div className={`preview ${playing ? "preview--playing" : ""}`}>
      <header className="pv-bar">
        <div className="pv-bar__left">
          <span className="pv-bar__project">{project.name}</span>
          <span className="pv-bar__muted">· {view === "frontend" ? "Website" : "Backend-Flow"}</span>
        </div>

        <nav className="pv-switch" aria-label="Ansicht wechseln">
          <button
            type="button"
            className={view === "frontend" ? "pv-switch--on" : ""}
            aria-current={view === "frontend" ? "page" : undefined}
            onClick={() => switchView("frontend")}
          >
            <Glyph.Frontend />
            Frontend
          </button>
          <button
            type="button"
            className={view === "backend" ? "pv-switch--on" : ""}
            aria-current={view === "backend" ? "page" : undefined}
            onClick={() => switchView("backend")}
          >
            <Glyph.Backend />
            Backend
          </button>
        </nav>

        <div className="pv-bar__right">
          <PresenceMenu presence={presence} me={me} view={view} agents={project.agents} onShowView={switchView} />
          <button
            type="button"
            className={`pv-play ${playing ? "pv-play--on" : ""}`}
            aria-label={playing ? "Vorschau beenden" : "Vorschau abspielen"}
            aria-pressed={playing}
            title={playing ? "Vorschau beenden" : "Vorschau abspielen"}
            onClick={() => {
              setPlaying((v) => !v);
              setPointMode(false);
              setPopover(null);
            }}
          >
            {playing ? <Glyph.Stop /> : <Glyph.Play />}
          </button>
          <button type="button" className="pv-share" onClick={share}>
            {copied ? "Link kopiert" : "Teilen"}
          </button>
        </div>
      </header>

      <div className={`pv-body ${showNav ? (navCollapsed ? "pv-body--rail" : "") : "pv-body--nonav"}`}>
        {showNav && (
          <PreviewNav
            collapsed={navCollapsed}
            onCollapse={setNavCollapsed}
            selected={selectedEl}
            onSelect={select}
            pagePeople={sameView}
            people={peopleByArea}
            badges={elementAgents}
            commentCount={commentCount}
          />
        )}

        <main className="pv-center">
          <div className="pv-canvas" ref={canvasRef}>
            {view === "frontend" ? (
              <div className="pv-canvas__inner">
                <div className="pv-meta" style={{ maxWidth: DEVICE_WIDTH[device] }}>
                  <span className="pv-meta__left">
                    <button
                      type="button"
                      className={device === "desktop" ? "pv-meta--on" : ""}
                      onClick={() => setDevice("desktop")}
                    >
                      Desktop
                    </button>
                    <button
                      type="button"
                      className={device === "mobile" ? "pv-meta--on" : ""}
                      onClick={() => setDevice("mobile")}
                    >
                      Mobil
                    </button>
                    <span>· Reservieren</span>
                  </span>
                  <span className="pv-mono">{PAGE_URL}</span>
                </div>

                {pointMode && (
                  <p className="pv-banner">
                    <Glyph.Target />
                    Element anklicken und den Wunsch per Sprache oder Klick beschreiben.
                  </p>
                )}
                {created && <p className="pv-banner pv-banner--ok">Ticket {created} im Backlog angelegt.</p>}

                <div className={`pv-stage pv-stage--${device}`} ref={stageRef}>
                  <div className={`pv-frame pv-frame--${device} ${pointMode ? "pv-point" : ""}`}>
                    <BookingDemo h={h} />
                  </div>
                  {popover && (
                    <PointSpeakPopover
                      key={popover.id}
                      label={ELEMENT_LABEL[popover.id]}
                      pos={popover}
                      onClose={() => setPopover(null)}
                      onCreate={createFromPoint}
                    />
                  )}
                  <CursorLayer peers={sameView} bindCursor={bindCursor} />
                </div>
              </div>
            ) : (
              <div className="pv-canvas__inner">
                <div className="pv-flow-scroll">
                  <FlowDiagram
                    stageRef={stageRef}
                    selected={playing ? null : selectedNode}
                    onSelect={select}
                    people={peopleByArea}
                    badges={nodeAgents}
                    commentCount={commentCount}
                    cursors={sameView}
                    bindCursor={bindCursor}
                  />
                </div>
                <section className="pv-activity" aria-label="Aktivität">
                  {feed.length === 0 ? (
                    <div className="pv-activity__card">
                      <span className="pv-bar__muted">Noch keine Aktivität.</span>
                    </div>
                  ) : (
                    feed.map((e) => (
                      <div key={e.id} className="pv-activity__card">
                        <b>{e.who}</b>{" "}
                        <span className="pv-bar__muted">
                          {e.text.startsWith(e.who) ? e.text.slice(e.who.length) : e.text} · {clock(e.at)}
                        </span>
                      </div>
                    ))
                  )}
                </section>
              </div>
            )}
          </div>

          {!playing && (
            <div className="pv-dock" role="toolbar" aria-label="Werkzeuge">
              <button
                type="button"
                className={`pv-tool ${!pointMode ? "pv-tool--on" : ""}`}
                aria-label="Auswählen"
                aria-pressed={!pointMode}
                title="Auswählen"
                onClick={() => {
                  setPointMode(false);
                  setPopover(null);
                }}
              >
                <Glyph.Pointer />
              </button>
              {view === "frontend" && (
                <button
                  type="button"
                  className={`pv-tool ${pointMode ? "pv-tool--on" : ""}`}
                  aria-label="Point & Speak"
                  aria-pressed={pointMode}
                  title="Point & Speak"
                  onClick={() => {
                    setPointMode((v) => !v);
                    setPopover(null);
                  }}
                >
                  <Glyph.Target />
                </button>
              )}
              <button type="button" className="pv-tool" aria-label="Kommentar" title="Kommentar" onClick={() => focusInput(commentRef)}>
                <Glyph.Comment />
              </button>
              <span className="pv-dock__sep" />
              <button type="button" className="pv-ai-btn" onClick={() => focusInput(aiRef)}>
                <Glyph.Sparkle />
                {view === "frontend" ? "AI fragen" : "Flow mit AI ändern"}
              </button>
            </div>
          )}
        </main>

        {!playing && (
          <Inspector
            project={project}
            update={update}
            me={me}
            view={view}
            tab={tab}
            onTab={setTab}
            selection={selection}
            here={peopleByArea[area] ?? []}
            agents={(view === "frontend" ? elementAgents : nodeAgents)[area] ?? []}
            comments={commentsByArea[area] ?? []}
            online={status === "online"}
            onComment={(text) => sendComment(area, text)}
            aiMessages={aiLog[aiKey] ?? []}
            onAsk={askAi}
            commentRef={commentRef}
            aiRef={aiRef}
          />
        )}
      </div>
    </div>
  );
}
