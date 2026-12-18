import { useRef, useState } from "react";
import type { PeerInfo, View } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { translate, useT } from "../../lib/i18n";
import { ROLES } from "../../lib/roles";
import { logEntry } from "../../lib/store";
import type { Agent, Role } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { CursorLayer } from "../cursors/CursorLayer";
import { usePresence } from "../presence/usePresence";
import { BookingDemo, type ElementId, type PickHandlers } from "./BookingDemo";
import { ROLE_NODE, flowNodes, type NodeId } from "./flow";
import { FlowDiagram } from "./FlowDiagram";
import { Inspector, type InspectorTab, type Selection } from "./Inspector";
import { ROLE_ELEMENT, clock, elementLabel } from "./labels";
import { PointSpeakPopover, type PopoverPos } from "./PointSpeakPopover";
import { PresenceMenu } from "./PresenceMenu";
import { PreviewNav } from "./PreviewNav";
import { userTicket } from "./ticket";
import "./preview.css";

const PAGE_URL = "bistro-wien.at/reservieren";

/** Height kept free above the bottom of the canvas for the tool dock, px. */
const DOCK_SPACE = 80;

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
 * Preview tab: a Figma-like canvas for the page (frontend) and an n8n-like flow for the logic
 * (backend). Everyone in the room sees each other's cursors, what they point at and their
 * comments (F03); agents show where they work (F05); Point & Speak (F08) and Abnahme (F09).
 */
export function PreviewView({ project, update, me }: TabProps) {
  const t = useT();
  const [view, setView] = useState<View>("frontend");
  const presence = usePresence({ view });
  const { peers, comments, bindCursor, stageRef, canvasRef, sendComment, status } = presence;

  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("auswahl");
  const [selectedEl, setSelectedEl] = useState<ElementId>("guests");
  const [selectedNode, setSelectedNode] = useState<NodeId>("rule");
  const [pointMode, setPointMode] = useState(false);
  const [popover, setPopover] = useState<({ id: ElementId } & PopoverPos) | null>(null);
  const [created, setCreated] = useState("");
  const [copied, setCopied] = useState(false);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const aiRef = useRef<HTMLTextAreaElement>(null);

  const sameView = peers.filter((p) => p.view === view);
  const peopleByArea = byArea(sameView, (p) => p.area);
  const commentsHere = comments.filter((c) => c.view === view);
  const commentsByArea = byArea(commentsHere, (c) => c.area);
  const commentCount = Object.fromEntries(Object.entries(commentsByArea).map(([k, v]) => [k, v.length]));

  const active = project.agents.filter((a) => a.status === "working" || a.status === "waiting");
  const elementAgents = byArea<Agent>(active, (a) => ROLE_ELEMENT[a.role]);
  const nodeAgents = byArea<Agent>(active, (a) => ROLE_NODE[a.role]);

  const area = view === "frontend" ? selectedEl : selectedNode;
  const node = flowNodes().find((n) => n.id === selectedNode)!;
  const selection: Selection =
    view === "frontend"
      ? {
          area,
          label: elementLabel(selectedEl),
          sub: t("Seite Reservieren, {url}", { url: PAGE_URL }),
          icon: "draw_abstract",
          details: [],
        }
      : { area, label: node.label, sub: node.sub, icon: node.icon, details: node.details };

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
    setTab("auswahl");
    requestAnimationFrame(() => ref.current?.focus());
  };

  /** `how` is a log sentence with {me}, {key} and {role}. */
  const addTicket = (title: string, description: string, how: string) => {
    const role: Role = view === "backend" ? "backend" : "frontend";
    const ticket = { ...userTicket(project, title, description), role };
    const text = translate(how, { me, key: ticket.key, role: translate(ROLES[role].label) });
    update((p) => ({
      ...p,
      tickets: [...p.tickets, ticket],
      log: [...p.log, logEntry(me, text, "zuweisung")],
    }));
    return ticket.key;
  };

  const askAi = (wish: string) =>
    addTicket(
      `${selection.label}: ${wish.slice(0, 60)}`,
      translate("Aus der Vorschau ({where}).\n\nElement: {label}\nWunsch: {wish}", {
        where: view === "frontend" ? PAGE_URL : translate("Buchungs-Flow"),
        label: selection.label,
        wish,
      }),
      "{me} hat {key} per AI-Assistent an den {role}-Agenten geschickt",
    );

  const createFromPoint = (wish: string) => {
    if (!popover) return;
    const label = elementLabel(popover.id);
    const key = addTicket(
      `${label}: ${wish.slice(0, 60)}`,
      translate("Point & Speak in der Vorschau ({where}).\n\nElement: {label}\nWunsch: {wish}", { where: PAGE_URL, label, wish }),
      "{me} hat {key} per Point & Speak an den {role}-Agenten geschickt",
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
      window.prompt(t("Link kopieren:"), window.location.href);
    }
  };

  const h: PickHandlers = {
    pointMode,
    selected: popover?.id ?? selectedEl,
    badges: elementAgents,
    people: peopleByArea,
    commentCount,
    onSelect: select,
    onPick: (id, el) => {
      const stage = stageRef.current!.getBoundingClientRect();
      const canvas = canvasRef.current!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left - stage.left, stage.width - 336));
      setSelectedEl(id);
      setPopover({
        id,
        top: r.bottom - stage.top + 8,
        above: r.top - stage.top - 8,
        minTop: canvas.top - stage.top + 8,
        maxBottom: canvas.bottom - stage.top - DOCK_SPACE,
        left,
      });
      setCreated("");
    },
  };

  const feed = [...project.log].sort((a, b) => b.at - a.at).slice(0, 3);

  return (
    <div className={`preview preview--${view}`}>
      <header className="pv-bar">
        <div className="seg" role="tablist" aria-label={t("Ansicht")}>
          <button className={view === "frontend" ? "seg--on" : ""} onClick={() => switchView("frontend")}>
            <Icon name="draw_abstract" size={15} />
            Frontend
          </button>
          <button className={view === "backend" ? "seg--on" : ""} onClick={() => switchView("backend")}>
            <Icon name="flowchart" size={15} />
            Backend
          </button>
        </div>
        <span className="pv-bar__path">
          {view === "frontend" ? (
            <>
              <T k="Seiten" /> / <b>Reservieren</b>
            </>
          ) : (
            <>
              <T k="Flows" /> / <b>
                <T k="Reservierung" />
              </b>
            </>
          )}
        </span>

        <div className="pv-bar__right">
          {view === "frontend" && (
            <div className="seg">
              <button className={device === "desktop" ? "seg--on" : ""} onClick={() => setDevice("desktop")}>
                Desktop
              </button>
              <button className={device === "mobile" ? "seg--on" : ""} onClick={() => setDevice("mobile")}>
                <T k="Mobil" />
              </button>
            </div>
          )}
          <button className="btn btn--sm" onClick={share}>
            <Icon name={copied ? "check_circle" : "join"} size={15} />
            <T k={copied ? "Link kopiert" : "Teilen"} />
          </button>
          <PresenceMenu presence={presence} projectId={project.id} view={view} agents={project.agents} onShowView={switchView} />
        </div>
      </header>

      <div className={`pv-body ${view === "frontend" && !navCollapsed ? "" : "pv-body--narrow"}`}>
        {view === "frontend" ? (
          <PreviewNav
            collapsed={navCollapsed}
            onCollapse={setNavCollapsed}
            selected={selectedEl}
            onSelect={select}
            people={peopleByArea}
            badges={elementAgents}
            commentCount={commentCount}
          />
        ) : (
          <nav className="pnav pnav--rail" aria-label={t("Flows")}>
            <span className="pnav__icon pnav__icon--on" title={t("Flow: Reservierung")}>
              <Icon name="flowchart" size={18} />
            </span>
          </nav>
        )}

        <div className="pv-center">
          <div className="pv-canvas" ref={canvasRef}>
            {view === "frontend" ? (
              <div className="pv-canvas__inner">
                {pointMode && (
                  <p className="pv-banner">
                    <Icon name="ads_click" size={16} />
                    {t("Element anklicken und den Wunsch per Sprache oder Klick beschreiben.")}
                  </p>
                )}
                {created && (
                  <p className="pv-banner pv-banner--ok">
                    <Icon name="check_circle" size={16} />
                    {t("Ticket {key} im Backlog angelegt.", { key: created })}
                  </p>
                )}
                <div className={`pv-stage pv-stage--${device}`} ref={stageRef}>
                  <div className={`browser browser--${device} ${pointMode ? "pv-point" : ""}`}>
                    <div className="browser__bar">
                      <span className="browser__dots">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="browser__url">
                        <Icon name="key_vertical" size={13} />
                        {PAGE_URL}
                      </span>
                      <span className="badge badge--ok">
                        <T k="Vorschau" />
                      </span>
                    </div>
                    <div className="browser__page" data-theme-exempt>
                      <BookingDemo h={h} />
                    </div>
                  </div>

                  {popover && (
                    <PointSpeakPopover
                      key={popover.id}
                      label={elementLabel(popover.id)}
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
                <FlowDiagram
                  stageRef={stageRef}
                  selected={selectedNode}
                  onSelect={select}
                  people={peopleByArea}
                  badges={nodeAgents}
                  commentCount={commentCount}
                  cursors={sameView}
                  bindCursor={bindCursor}
                />
                <section className="pv-strip">
                  <span className="pv-strip__title">
                    <Icon name="browse_activity" size={15} /> <T k="Letzte Aktivität" />
                  </span>
                  {feed.length === 0 ? (
                    <span className="small muted">{t("Noch keine Einträge.")}</span>
                  ) : (
                    feed.map((e) => (
                      <span key={e.id} className="pv-strip__item">
                        <span className={`feed__kind feed__kind--${e.kind}`} />
                        <span className="pv-strip__text">{e.text}</span>
                        <span className="small muted">{clock(e.at)}</span>
                      </span>
                    ))
                  )}
                </section>
              </div>
            )}
          </div>

          <div className="pv-dock" role="toolbar" aria-label={t("Werkzeuge")}>
            <button
              className={`pv-dock__btn ${!pointMode ? "pv-dock__btn--on" : ""}`}
              onClick={() => {
                setPointMode(false);
                setPopover(null);
              }}
              title={t("Auswählen")}
            >
              <Icon name="adjust" size={18} />
              <span>
                <T k="Auswählen" />
              </span>
            </button>
            {view === "frontend" && (
              <button
                className={`pv-dock__btn ${pointMode ? "pv-dock__btn--on" : ""}`}
                onClick={() => {
                  setPointMode((v) => !v);
                  setPopover(null);
                }}
                title="Point & Speak"
              >
                <Icon name="ads_click" size={18} />
                <span>Point &amp; Speak</span>
              </button>
            )}
            <span className="pv-dock__sep" />
            <button className="pv-dock__btn" onClick={() => focusInput(commentRef)} title={t("Kommentar")}>
              <Icon name="comment_bank" size={18} />
              <span>
                <T k="Kommentar" />
              </span>
            </button>
            <button className="pv-dock__btn pv-dock__btn--ai" onClick={() => focusInput(aiRef)} title={t("AI fragen")}>
              <Icon name="auto_awesome_motion" size={18} />
              <span>
                <T k="AI fragen" />
              </span>
            </button>
          </div>
        </div>

        <Inspector
          project={project}
          update={update}
          me={me}
          view={view}
          tab={tab}
          onTab={setTab}
          selection={selection}
          here={(peopleByArea[area] ?? []) as PeerInfo[]}
          agents={(view === "frontend" ? elementAgents : nodeAgents)[area] ?? []}
          comments={commentsByArea[area] ?? []}
          online={status === "online"}
          onComment={(text) => sendComment(area, text)}
          onAsk={askAi}
          commentRef={commentRef}
          aiRef={aiRef}
        />
      </div>
    </div>
  );
}
