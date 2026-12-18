import { useRef } from "react";
import { useBuild } from "../../lib/build";
import { ROLES } from "../../lib/roles";
import "./build.css";

const PHASE_LABEL = { setup: "Vorbereitung", building: "Team baut", review: "Durchsicht", approved: "Freigegeben" } as const;

/** Strip above Board and Vorschau: where the project stands and the one action that is due next. */
export function BuildBar({ projectId }: { projectId: string }) {
  const { status, state, actionError, busy, upload, start } = useBuild();
  const fileRef = useRef<HTMLInputElement>(null);

  if (!state) {
    return (
      <div className="bbar">
        <span className="bbar__chip bbar__chip--off">{status === "connecting" ? "Verbinde…" : "Offline"}</span>
        <span className="bbar__text">
          {status === "connecting" ? "Verbindung zum Server wird aufgebaut." : "Keine Verbindung zum Server. Der Lauf der Agenten braucht das Backend."}
        </span>
      </div>
    );
  }

  const working = state.team.find((a) => a.status === "working");
  const open = state.feedback.filter((f) => f.iteration === state.iteration).length;

  return (
    <div className="bbar">
      <span className={`bbar__chip bbar__chip--${state.phase}`}>{PHASE_LABEL[state.phase]}</span>

      {state.phase === "setup" && (
        <>
          <span className="bbar__text">
            {state.uploads.length === 0
              ? "Kundennachrichten hochladen (Teams-, Slack-Export, Notizen), dann das Team starten."
              : `${state.uploads.length} Datei${state.uploads.length === 1 ? "" : "en"} hochgeladen: ${state.uploads.map((u) => u.name).join(", ")}`}
          </span>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            accept=".md,.txt,.csv,.json,.html,.log,text/*"
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              for (const file of files) await upload(file);
            }}
          />
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => fileRef.current?.click()}>
            Datei hochladen
          </button>
          <button type="button" className="btn btn--sm btn--primary" disabled={busy || state.team.length === 0} onClick={() => void start()}>
            Team starten
          </button>
        </>
      )}

      {state.phase === "building" && (
        <>
          <span className="bbar__steps" aria-label="Fortschritt">
            {state.team.map((a) => (
              <span key={a.id} className={`bbar__step bbar__step--${a.status}`} style={{ borderColor: ROLES[a.role].color }} title={`${a.name} · ${ROLES[a.role].label}`}>
                {a.name}
              </span>
            ))}
          </span>
          <span className="bbar__text">
            Iteration {state.iteration}
            {working ? ` · ${working.name}: ${working.step ?? "arbeitet"}` : ""}. Fragen und Anmerkungen sind gesperrt, bis das Team fertig ist.
          </span>
        </>
      )}

      {state.phase === "review" && (
        <>
          <span className="bbar__text">
            Version {state.iteration} ist fertig. {open} Anmerkung{open === 1 ? "" : "en"}, {state.confirmed.length} von {state.present.length} haben bestätigt.
          </span>
          <a className="btn btn--sm btn--primary" href={`#/p/${projectId}/preview`}>
            In der Vorschau prüfen
          </a>
        </>
      )}

      {state.phase === "approved" && <span className="bbar__text">Version {state.iteration} wurde von allen bestätigt und ist freigegeben.</span>}

      <span className="bbar__mode" title={state.ai === "live" ? "Die Agenten nutzen den KI-Endpunkt." : "Kein KI-Schlüssel gesetzt: eingebauter Demo-Lauf."}>
        {state.ai === "live" ? "KI live" : "Demo-Lauf"}
      </span>

      {(actionError ?? state.error) && <p className="bbar__error">{actionError ?? state.error}</p>}
    </div>
  );
}
