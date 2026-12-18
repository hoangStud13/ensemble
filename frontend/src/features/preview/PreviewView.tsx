import { useEffect, useRef, useState, type ReactNode } from "react";
import type { TabProps } from "../../pages/WorkspacePage";
import { BackendCanvas } from "./BackendCanvas";
import { FrontendCanvas } from "./FrontendCanvas";
import { Glyph } from "./glyphs";
import { BACKEND_PANEL, BACKEND_TEAM, BRANCH_STATUS, FRONTEND_PANEL, FRONTEND_SELECTION, NODE_SELECTION, ONLINE, PEOPLE } from "./mock";
import { Avatar, PresenceMenu, type View } from "./PresenceMenu";
import { PreviewNav } from "./PreviewNav";
import { SidePanel, SideSection, type Reveal } from "./SidePanel";
import "./workspace.css";

const ZOOM_MIN = 10;
const ZOOM_MAX = 200;
const ZOOM_STEPS = [10, 25, 50, 75, 100, 125, 150, 200];

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z)));
/** Next preset above or below the current zoom. */
const stepZoom = (z: number, dir: 1 | -1) =>
  (dir > 0 ? ZOOM_STEPS.find((s) => s > z) : [...ZOOM_STEPS].reverse().find((s) => s < z)) ?? z;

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

/**
 * Preview tab, one to one after the workspace design, in a light theme: the page on a canvas
 * (frontend) and the realtime backend as a flow (backend). All content is mocked in mock.ts
 * for now; later the live room and the backend deliver it.
 */
export function PreviewView({ project }: TabProps) {
  const [view, setView] = useState<View>("frontend");
  const [tool, setTool] = useState<ToolId>("select");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [zoom, setZoom] = useState(100);
  const canvasRef = useRef<HTMLElement>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);

  // Ctrl or Cmd plus mouse wheel (and trackpad pinch) zooms the canvas instead of the browser page.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const switchView = (next: View) => {
    setView(next);
    setTool("select");
  };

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
      window.prompt("Link kopieren:", window.location.href);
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
          <span className="ws-muted">· {view === "frontend" ? "Website" : "Realtime-Backend"}</span>
        </div>

        <nav className="ws-switch" aria-label="Ansicht wechseln">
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
          {view === "frontend" ? (
            <>
              <PresenceMenu onShowView={switchView} />
              <button
                type="button"
                className={`ws-play ${playing ? "ws-play--on" : ""}`}
                aria-label={playing ? "Vorschau beenden" : "Vorschau abspielen"}
                aria-pressed={playing}
                onClick={() => setPlaying((v) => !v)}
              >
                {playing ? <Glyph.Stop /> : <Glyph.Play />}
              </button>
            </>
          ) : (
            <>
              <ul className="ws-online" aria-label="Gerade online">
                {ONLINE.map((id) => (
                  <li key={id} title={PEOPLE[id].name}>
                    <Avatar p={PEOPLE[id]} size={30} ring="var(--ws-panel)" />
                  </li>
                ))}
              </ul>
              <span className="ws-branch">
                <span className="ws-dot" />
                {BRANCH_STATUS}
              </span>
            </>
          )}
          <button type="button" className="ws-share" onClick={share}>
            {copied ? "Link kopiert" : "Teilen"}
          </button>
        </div>
      </header>

      <div className="ws-body">
        {view === "frontend" && <PreviewNav collapsed={navCollapsed} onCollapse={setNavCollapsed} />}

        <main className={`ws-canvas ws-canvas--${view}`} ref={canvasRef}>
          <div className="ws-stage">
            <div className="ws-zoom" style={{ zoom: zoom / 100 }}>
              {view === "frontend" ? <FrontendCanvas /> : <BackendCanvas />}
            </div>
          </div>

          <div className="ws-dock" role="toolbar" aria-label="Werkzeuge">
            {TOOLS[view].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`ws-tool ${tool === t.id ? "ws-tool--on" : ""}`}
                aria-label={t.label}
                aria-pressed={tool === t.id}
                title={t.label}
                onClick={() => pickTool(t.id)}
              >
                {t.icon}
              </button>
            ))}
            <span className="ws-dock__sep" />
            <div className="ws-zoomer" role="group" aria-label="Zoom">
              <button type="button" aria-label="Verkleinern" title="Verkleinern" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((z) => stepZoom(z, -1))}>
                −
              </button>
              <button type="button" className="ws-zoomer__value" aria-label={`Zoom ${zoom} Prozent, auf 100 Prozent zurücksetzen`} title="Auf 100 % zurücksetzen" onClick={() => setZoom(100)}>
                {zoom}%
              </button>
              <button type="button" aria-label="Vergrößern" title="Vergrößern" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((z) => stepZoom(z, 1))}>
                +
              </button>
            </div>
            <span className="ws-dock__sep" />
            <button type="button" className="ws-ai-btn" onClick={() => focus("ai")}>
              <Glyph.Sparkle />
              {view === "frontend" ? "AI fragen" : "Flow mit AI erklären"}
            </button>
          </div>
        </main>

        {view === "frontend" ? (
          <SidePanel key="frontend" label="Auswahl, Kommentare und AI" data={FRONTEND_PANEL} reveal={reveal}>
            <SideSection title={<span className="ws-label">Ausgewählt</span>}>
              <p className="ws-side__title">{FRONTEND_SELECTION.title}</p>
              <div className="ws-chips">
                {FRONTEND_SELECTION.chips.map((c) => (
                  <span key={c.who} className="ws-chip">
                    <Avatar p={PEOPLE[c.who]} size={20} />
                    {c.text}
                  </span>
                ))}
              </div>
            </SideSection>
          </SidePanel>
        ) : (
          <SidePanel key="backend" label="Node, Team, Kommentare und AI" data={BACKEND_PANEL} reveal={reveal}>
            <SideSection title={<span className="ws-label">Ausgewählter Node</span>}>
              <p className="ws-side__title ws-side__title--tight">{NODE_SELECTION.title}</p>
              <p className="ws-side__file ws-mono">{NODE_SELECTION.file}</p>
              <div className="ws-kv">
                {NODE_SELECTION.details.map(([k, v]) => (
                  <span key={k} className="ws-kv__row">
                    <span className="ws-muted">{k}</span>
                    <span>{v}</span>
                  </span>
                ))}
              </div>
            </SideSection>
            <SideSection title="Wer arbeitet woran">
              <div className="ws-team">
                {BACKEND_TEAM.map((row) => (
                  <div key={row.who} className="ws-team__row">
                    <Avatar p={PEOPLE[row.who]} size={24} />
                    <span className="ws-team__name">{PEOPLE[row.who].name}</span>
                    {row.open ? (
                      <button type="button" className="ws-link" onClick={() => switchView(row.open!)}>
                        {row.where}
                      </button>
                    ) : (
                      <span className="ws-muted">{row.where}</span>
                    )}
                  </div>
                ))}
              </div>
            </SideSection>
          </SidePanel>
        )}
      </div>
    </div>
  );
}
