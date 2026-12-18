import type { BuildState } from "../../../../shared/build";
import type { BuildStatus } from "../../lib/build";
import { API_BASE } from "../../lib/config";

interface Props {
  status: BuildStatus;
  state: BuildState | null;
  /** The html file shown in the frame */
  page: string;
  /** True while the canvas is in play mode: the frame fills the stage */
  playing: boolean;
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
export function LiveCanvas({ status, state, page, playing }: Props) {
  if (!state) {
    return status === "offline" ? (
      <Placeholder title="Server nicht erreichbar" text="Die Vorschau braucht den Ensemble-Server. Die Verbindung wird automatisch neu aufgebaut." />
    ) : (
      <Placeholder title="Verbinde …" text="Der Projektzustand wird geladen." />
    );
  }

  if (!state.site || !state.site.files.includes(page)) {
    if (state.phase === "planning") {
      const pm = state.team.find((a) => a.role === "pm");
      return <Placeholder title="Der PM plant" text={pm?.step ? `${pm.name}: ${pm.step}` : "Der PM-Agent zerlegt den Projektkontext in Tickets. Danach kann das Team starten."} />;
    }
    return state.phase === "building" ? (
      <Placeholder title="Das Team arbeitet" text="Sobald die erste Datei fertig ist, erscheint die Seite hier und aktualisiert sich nach jedem Schritt." />
    ) : (
      <Placeholder title="Noch nichts gebaut" text="Lade oben die Unterlagen des Kunden hoch und starte das Team. Die Seite entsteht dann hier, Schritt für Schritt." />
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
          Version {state.iteration} · Stand {state.site.version}
        </span>
        {state.phase === "building" && (
          <span className="ws-frame__busy">
            <span className="ws-dot ws-dot--pulse" />
            {working ? `${working.name} baut` : "wird gebaut"}
          </span>
        )}
      </div>
      <iframe key={page} className="ws-frame__page" title={`Vorschau ${page}`} src={src} sandbox="allow-scripts allow-forms" />
    </div>
  );
}
