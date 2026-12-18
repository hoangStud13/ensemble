import { useState, type ReactNode } from "react";
import type { TabProps } from "../../pages/WorkspacePage";
import { BackendCanvas } from "./BackendCanvas";
import { FrontendCanvas } from "./FrontendCanvas";
import { Glyph } from "./glyphs";
import { type Comment, BACKEND_PANEL, BRANCH_STATUS, FRONTEND_PANEL, FRONTEND_SELECTION, NODE_SELECTION } from "./mock";
import { AgentRows, followTarget, isHere, TeamRow, Avatar, PresenceMenu, type View } from "./PresenceMenu";
import { PreviewNav } from "./PreviewNav";
import { SidePanel, SideSection, type Reveal } from "./SidePanel";
import "./workspace.css";

import { useTeam, type TeamMember } from "../../lib/team";
import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { uid } from "../../lib/plan";
import { inkOn } from "../../lib/color";
import { usePresence } from "../presence/usePresence";
import { useZoomPan, MAX_ZOOM, MIN_ZOOM } from "../board/zoom";

type ToolId = "select" | "frame" | "text" | "node" | "connect" | "note" | "comment";

const TOOLS: Record<View, { id: ToolId; label: string; icon: ReactNode }[]> = {
  frontend: [
    { id: "select", label: "Auswählen", icon: <Glyph.Pointer /> },
    { id: "frame", label: "Rahmen", icon: <Glyph.Frame /> },
    { id: "text", label: "Text", icon: <Glyph.Text /> },
    { id: "note", label: "Haftnotiz", icon: <Glyph.Note /> },
    { id: "comment", label: "Kommentar", icon: <Glyph.Comment /> },
  ],
  backend: [
    { id: "select", label: "Auswählen", icon: <Glyph.Pointer /> },
    { id: "node", label: "Node hinzufügen", icon: <Glyph.AddNode /> },
    { id: "connect", label: "Verbindung ziehen", icon: <Glyph.Connect /> },
    { id: "note", label: "Haftnotiz", icon: <Glyph.Note /> },
    { id: "comment", label: "Kommentar", icon: <Glyph.Comment /> },
  ],
};

export function PreviewView({ project }: TabProps) {
  const [view, setView] = useState<View>("frontend");
  const [tool, setTool] = useState<ToolId>("select");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const t = useT();
  const team = useTeam();
  const presence = usePresence({view});
  const zoom = useZoomPan(view === "frontend" ? 760 : 1056, view === "frontend" ? 650 : 605,
    { top: 24, bottom: 24, side: 24 }, "button, input, a");
  const [threads, setThreads] = useState<Record<View, Comment[]>>({
    frontend: FRONTEND_PANEL.comments,
    backend: BACKEND_PANEL.comments,
  });
  const comments = threads[view];
  const threadCount = comments.length + presence.comments.filter(c => c.view === view).length;
  function postComment(text: string) {
    if (presence.status === "online") {
      presence.sendComment(presence.myArea ?? (view === "frontend" ? "hero" : "rooms"), text);
      return;
    }
    const local: Comment = { id: uid(), who: "me", time: "Nur in diesem Fenster", text };
    setThreads(current => ({...current, [view]: [...current[view], local]}));
  }
  const percent = Math.round(zoom.view.k * 100);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);

  function switchView(next: View) {
    zoom.fit();
    setView(next);
    setTool("select");
    setPlaying(false);
    setReveal(null);
  }

  function follow(m: TeamMember) {
    const target = followTarget(m);
    if ("view" in target) switchView(target.view);
    else location.hash = "/p/" + project.id + "/" + target.tab;
  }

  const focus = (target: Reveal["target"]) => setReveal((r) => ({ target, n: (r?.n ?? 0) + 1 }));

  const pickTool = (id: ToolId) => {
    setTool(id);
    if (id === "comment") focus("comment");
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

  return (
    <div className="ws">
      <header className="ws-bar">
        <div className="ws-bar__left">
          <Glyph.Logo />
          <span className="ws-bar__brand">Ensemble</span>
          <span className="ws-bar__slash">/</span>
          <span className="ws-bar__project">{project.name}</span>
          <span className="ws-muted">· <T k={view === "frontend" ? "Website" : "Realtime-Backend"} /></span>
        </div>

        <nav className="ws-switch" aria-label={t("Ansicht wechseln")}>
          <button type="button" className={view === "frontend" ? "ws-switch--on" : ""} aria-current={view === "frontend" ? "page" : undefined} onClick={() => switchView("frontend")}>
            <Glyph.Frontend />
            Frontend
          </button>
          <button type="button" className={view === "backend" ? "ws-switch--on" : ""} aria-current={view === "backend" ? "page" : undefined} onClick={() => switchView("backend")}>
            <Glyph.Backend />
            Backend
          </button>
        </nav>

        <div className="ws-bar__right">
          <PresenceMenu view={view} agents={project.agents} onFollow={follow} />
          {view === "frontend" ? (
            <>
              <button
                type="button"
                className={`ws-play ${playing ? "ws-play--on" : ""}`}
                aria-label={t(playing ? "Vorschau beenden" : "Vorschau abspielen")}
                aria-pressed={playing}
                onClick={() => setPlaying((v) => !v)}
              >
                {playing ? <Glyph.Stop /> : <Glyph.Play />}
              </button>
            </>
          ) : (
            <>
              <span className="ws-branch">
                <span className="ws-dot" />
                <T k={BRANCH_STATUS} />
              </span>
            </>
          )}
          <button type="button" className="ws-share" onClick={share}>
            <T k={copied ? "Link kopiert" : "Teilen"} />
          </button>
        </div>
      </header>

      <div className="ws-body">
        {view === "frontend" && <PreviewNav collapsed={navCollapsed} onCollapse={setNavCollapsed} />}

        <main className={`ws-canvas ws-canvas--${view}`}>
          <div className="ws-stage" ref={zoom.ref} {...zoom.handlers}>
            <div ref={presence.canvasRef}>
              <div className="ws-zoom" ref={presence.stageRef} style={{ transform: `translate(${zoom.view.x}px,${zoom.view.y}px) scale(${zoom.view.k})` }}>
                {view === "frontend" ? <FrontendCanvas threadCount={threadCount} playing={playing} comment={() => focus("comment")} /> :
                  <BackendCanvas threadCount={threadCount} comment={() => focus("comment")} />}
                {!playing && presence.peers.filter(p => p.view === view && p.id !== presence.self?.id).map(p => (
                  <div className="ws-cursor" aria-hidden="true" key={p.id} ref={el => presence.bindCursor(p.id, el)} style={{left: 0, top: 0, opacity: 0}}>
                    <Glyph.Cursor color={p.color} />
                    <span style={{background: p.color, color: inkOn(p.color)}}>{p.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="ws-dock" role="toolbar" aria-label={t("Werkzeuge")}>
            {TOOLS[view].map(({ id, label, icon }) => (
              <button
                key={id}
                type="button"
                className={`ws-tool ${tool === id ? "ws-tool--on" : ""}`}
                aria-label={t(label)}
                aria-pressed={tool === id}
                title={t(label)}
                onClick={() => pickTool(id)}
              >
                {icon}
              </button>
            ))}
            <span className="ws-dock__sep" />
            <div className="ws-zoomer" role="group" aria-label="Zoom">
              <button type="button" aria-label={t("Verkleinern")} title={t("Verkleinern")} disabled={zoom.view.k <= MIN_ZOOM} onClick={() => zoom.zoomBy(0.8)}>
                −
              </button>
              <button type="button" className="ws-zoomer__value" aria-label={t("Zoom {n} Prozent, zurücksetzen", { n: percent })} title={t("Auf 100 % zurücksetzen")} onClick={() => zoom.zoomBy(1 / zoom.view.k)}>
                {percent}%
              </button>
              <button type="button" aria-label={t("Vergrößern")} title={t("Vergrößern")} disabled={zoom.view.k >= MAX_ZOOM} onClick={() => zoom.zoomBy(1.25)}>
                +
              </button>
              <button type="button" aria-label={t("Einpassen")} title={t("Einpassen")} onClick={zoom.fit}><Glyph.Fit /></button>
            </div>
            <span className="ws-dock__sep" />
            <button type="button" className="ws-ai-btn" onClick={() => focus("ai")}>
              <Glyph.Sparkle />
              <T k={view === "frontend" ? "AI fragen" : "Flow mit AI erklären"} />
            </button>
          </div>
        </main>

        {view === "frontend" ? (
          <SidePanel comments={comments} onComment={postComment} presence={presence} view={view} key="frontend" label="Auswahl, Kommentare und AI" data={FRONTEND_PANEL} reveal={reveal}>
            <SideSection title={<span className="ws-label"><T k="Ausgewählt" /></span>}>
              <p className="ws-side__title">{t(FRONTEND_SELECTION.title)}</p>
              <div className="ws-chips">
                {team.filter(m => m.online && isHere(m,view)).map(m => (
                  <span key={m.id} className="ws-chip">
                    <Avatar p={m} size={20} /> {m.name}
                  </span>
                ))}
              </div>
            </SideSection>
          </SidePanel>
        ) : (
          <SidePanel comments={comments} onComment={postComment} presence={presence} view={view} key="backend" label="Node, Team, Kommentare und AI" data={BACKEND_PANEL} reveal={reveal}>
            <SideSection title={<span className="ws-label"><T k="Ausgewählter Node" /></span>}>
              <p className="ws-side__title ws-side__title--tight">{NODE_SELECTION.title}</p>
              <p className="ws-side__file ws-mono">{NODE_SELECTION.file}</p>
              <div className="ws-kv">
                {NODE_SELECTION.details.map(([k, v]) => (
                  <span key={k} className="ws-kv__row">
                    <span className="ws-muted">{t(k)}</span>
                    <span>{t(v)}</span>
                  </span>
                ))}
              </div>
            </SideSection>
            <SideSection title={<T k="Wer arbeitet woran" />}>
              <div className="ws-team">
                {team.map(m => <TeamRow key={m.id} m={m} onFollow={follow} view={view} size={24} />)}
                <AgentRows agents={project.agents} />
              </div>
            </SideSection>
          </SidePanel>
        )}
      </div>
    </div>
  );
}
