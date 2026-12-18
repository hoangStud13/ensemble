import { useEffect, useRef } from "react";
import type { BuildState } from "../../../../shared/build";
import type { BuildStatus } from "../../lib/build";
import { API_BASE } from "../../lib/config";
import { useT } from "../../lib/i18n";
import { parseInspectorMessage, type FocusRequest, type OutlineItem, type Selection } from "./inspect";

interface Props {
  status: BuildStatus;
  state: BuildState | null;
  /** The html file shown in the frame */
  page: string;
  /** True while the canvas is in play mode: the frame fills the stage */
  playing: boolean;
  /** A click in the page picks an element; off, the page works like in a browser */
  selectMode: boolean;
  /** Scroll to this section and pick it */
  focus: FocusRequest | null;
  /** Changes when the picked element was dropped outside the frame */
  cleared: number;
  onOutline: (page: string, items: OutlineItem[]) => void;
  onSelect: (selection: Selection | null) => void;
}

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="ws-frame ws-frame--empty">
      <b>{title}</b>
      <p>{text}</p>
    </div>
  );
}

/**
 * The page the agents built, served as static files by the server. It runs in a sandboxed frame:
 * scripts and forms work, but the page cannot reach the app around it.
 */
export function LiveCanvas({ status, state, page, playing, selectMode, focus, cleared, onOutline, onSelect }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const send = (message: object) => frameRef.current?.contentWindow?.postMessage(message, "*");
  const modeRef = useRef(selectMode);
  modeRef.current = selectMode;
  const handlers = useRef({ onOutline, onSelect });
  const t = useT();
  handlers.current = { onOutline, onSelect };

  // The page reports its sections after every load and change; each report gets the current mode back.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const message = parseInspectorMessage(e.data);
      if (!message) return;
      if (message.type === "outline") {
        handlers.current.onOutline(message.page, message.items);
        send({ type: "ensemble:mode", select: modeRef.current });
      } else handlers.current.onSelect(message.selection);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => send({ type: "ensemble:mode", select: selectMode }), [selectMode]);
  useEffect(() => {
    if (focus) send({ type: "ensemble:focus", id: focus.id });
  }, [focus]);
  useEffect(() => {
    if (cleared > 0) send({ type: "ensemble:clear" });
  }, [cleared]);

  if (!state) {
    return status === "offline" ? (
      <Placeholder title={t("Server nicht erreichbar")} text={t("Die Vorschau braucht den Ensemble-Server. Die Verbindung wird automatisch neu aufgebaut.")} />
    ) : (
      <Placeholder title={t("Verbinde …")} text={t("Der Projektzustand wird geladen.")} />
    );
  }

  if (!state.site || !state.site.files.includes(page)) {
    if (state.phase === "planning") {
      const pm = state.team.find((a) => a.role === "pm");
      return <Placeholder title={t("Der PM plant")} text={pm?.step ? `${pm.name}: ${pm.step}` : t("Der PM-Agent zerlegt den Projektkontext in Tickets. Danach kann das Team starten.")} />;
    }
    return state.phase === "building" ? (
      <Placeholder title={t("Das Team arbeitet")} text={t("Sobald die erste Datei fertig ist, erscheint die Seite hier und aktualisiert sich nach jedem Schritt.")} />
    ) : (
      <Placeholder title={t("Noch nichts gebaut")} text={t("Lade oben die Unterlagen des Kunden hoch und starte das Team. Die Seite entsteht dann hier, Schritt für Schritt.")} />
    );
  }

  const working = state.team.find((a) => a.status === "working");
  // The version in the address makes the frame reload after every step of the agents.
  // The server serves the site; with a separate API origin (VITE_API_URL) the frame has to point there too.
  const src = `${API_BASE}/sites/${encodeURIComponent(state.projectId)}/${page}?v=${state.site.version}`;

  return (
    <div className={`ws-frame ws-frame--live ${playing ? "ws-frame--play" : ""}`}>
      <div className="ws-frame__bar">
        <span className="ws-mono">{page}</span>
        <span className="ws-muted">
          {t("Version {n} · Stand {v}", { n: state.iteration, v: state.site.version })}
        </span>
        {state.phase === "building" && (
          <span className="ws-frame__busy">
            <span className="ws-dot ws-dot--pulse" />
            {working ? t("{name} baut", { name: working.name }) : t("wird gebaut")}
          </span>
        )}
      </div>
      <iframe key={page} ref={frameRef} className="ws-frame__page" title={t("Vorschau {page}", { page })} src={src} sandbox="allow-scripts allow-forms" />
    </div>
  );
}
