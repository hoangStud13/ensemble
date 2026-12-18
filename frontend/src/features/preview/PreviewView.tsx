import { useEffect, useRef, useState, type ReactNode } from "react";
import { InviteDialog } from "../../components/InviteDialog";
import type { TabProps } from "../../pages/WorkspacePage";
import { BackendCanvas } from "./BackendCanvas";
import { useBuild } from "../../lib/build";
import { Glyph } from "./glyphs";
import type { FocusRequest, OutlineItem, Selection } from "./inspect";
import { LiveCanvas } from "./LiveCanvas";
import { LivePanel } from "./LivePanel";
import { PresenceMenu, type View } from "./PresenceMenu";
import { PreviewNav } from "./PreviewNav";
import type { Reveal } from "./SidePanel";
import "./workspace.css";

const ZOOM_MIN = 10;
const ZOOM_MAX = 200;
const ZOOM_STEPS = [10, 25, 50, 75, 100, 125, 150, 200];

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z)));
/** Next preset above or below the current zoom. */
const stepZoom = (z: number, dir: 1 | -1) =>
  (dir > 0 ? ZOOM_STEPS.find((s) => s > z) : [...ZOOM_STEPS].reverse().find((s) => s < z)) ?? z;

type ToolId = "select" | "use" | "comment";

/** The backend view is a fixed illustration, so it has no tools beyond zoom. */
const TOOLS: Record<View, { id: ToolId; label: string; icon: ReactNode }[]> = {
  frontend: [
    { id: "select", label: "Element auswählen", icon: <Glyph.Pointer /> },
    { id: "use", label: "Seite bedienen (Links und Formulare funktionieren)", icon: <Glyph.Frontend /> },
    { id: "comment", label: "Anmerkung zum ausgewählten Element", icon: <Glyph.Comment /> },
  ],
  backend: [],
};

/**
 * Preview tab after the workspace design, in a light theme. Frontend: the static page the agents
 * built, live from the server, with notes, confirmation and questions. Backend: a fixed example
 * architecture (mock.ts), labelled as such; nothing in it comes from the project.
 */
export function PreviewView({ project }: TabProps) {
  const [view, setView] = useState<View>("frontend");
  const [tool, setTool] = useState<ToolId>("select");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [zoom, setZoom] = useState(100);
  const canvasRef = useRef<HTMLElement>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [playing, setPlaying] = useState(false);
  const [sharing, setSharing] = useState(false);
  const { status, state, me, meId } = useBuild();

  // The page in the frame: the one picked on the left, as long as the site still has it.
  const files = state?.site?.files ?? [];
  const [picked, setPicked] = useState("index.html");
  const page = files.includes(picked) ? picked : (files.find((f) => f === "index.html") ?? files.find((f) => f.endsWith(".html")) ?? "index.html");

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

  // What the page in the frame reports about itself: its sections and the element a person picked.
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [focusReq, setFocusReq] = useState<FocusRequest | null>(null);
  const [cleared, setCleared] = useState(0);
  const version = state?.site?.version ?? 0;
  useEffect(() => {
    // A new page or a new build is a new document: the old pick points nowhere.
    setSelection(null);
  }, [page, version]);
  useEffect(() => setOutline([]), [page]);

  const onOutline = (reported: string, items: OutlineItem[]) => {
    setOutline(items);
    // Someone followed a link inside the page: the navigation on the left follows.
    if (reported !== page && files.includes(reported)) setPicked(reported);
  };
  const clearSelection = () => {
    setSelection(null);
    setCleared((n) => n + 1);
  };

  const switchView = (next: View) => {
    setView(next);
    setTool("select");
  };

  const focus = (target: Reveal["target"]) => setReveal((r) => ({ target, n: (r?.n ?? 0) + 1 }));

  const pickTool = (id: ToolId) => {
    setTool(id);
    if (id === "comment") focus("comment");
  };

  return (
    <div className="ws">
      <header className="ws-bar">
        <div className="ws-bar__left">
          <Glyph.Logo />
          <span className="ws-bar__brand">Ensemble</span>
          <span className="ws-bar__slash">/</span>
          <span className="ws-bar__project">{project.name}</span>
          <span className="ws-muted">· {view === "frontend" ? "Website" : "Beispiel-Architektur"}</span>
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
              <PresenceMenu state={state} me={me} meId={meId} />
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
          ) : null}
          <button type="button" className="ws-share" title="Einladungslink für neue Mitglieder" onClick={() => setSharing(true)}>
            Teilen
          </button>
        </div>
      </header>

      <div className="ws-body">
        {view === "frontend" && !playing && <PreviewNav collapsed={navCollapsed} onCollapse={setNavCollapsed} files={files} page={page} onOpen={setPicked} outline={outline} selectedId={selection && selection.id >= 0 ? selection.id : null} onFocus={(id) => setFocusReq((r) => ({ id, n: (r?.n ?? 0) + 1 }))} />}

        <main className={`ws-canvas ws-canvas--${view}`} ref={canvasRef}>
          <div className="ws-stage">
            <div className="ws-zoom" style={{ zoom: zoom / 100 }}>
              {view === "frontend" ? <LiveCanvas status={status} state={state} page={page} playing={playing} selectMode={tool !== "use" && !playing} focus={focusReq} cleared={cleared} onOutline={onOutline} onSelect={setSelection} /> : <BackendCanvas />}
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
            {TOOLS[view].length > 0 && <span className="ws-dock__sep" />}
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
            {view === "frontend" && (
              <>
                <span className="ws-dock__sep" />
                <button type="button" className="ws-ai-btn" onClick={() => focus("ai")}>
                  <Glyph.Sparkle />
                  Team fragen
                </button>
              </>
            )}
          </div>
        </main>

        {view === "frontend" && !playing && <LivePanel reveal={reveal} selection={selection} onClearSelection={clearSelection} />}
      </div>
      {sharing && <InviteDialog members={project.members} onClose={() => setSharing(false)} />}
    </div>
  );
}
