import { useRef } from "react";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useT } from "../../lib/i18n";
import { ROLES } from "../../lib/roles";
import "./build.css";

const PHASE_LABEL = { planning: "PM plant", setup: "Vorbereitung", building: "Team baut", review: "Durchsicht", approved: "Freigegeben" } as const;

/** Strip above Board and Vorschau: where the project stands and the one action that is due next. */
export function BuildBar({ projectId }: { projectId: string }) {
  const { status, state, actionError, busy, uploading, upload, start } = useBuild();
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);

  if (!state) {
    return (
      <div className="bbar">
        <span className="bbar__chip bbar__chip--off">
          <T k={status === "connecting" ? "Verbinde…" : "Offline"} />
        </span>
        <span className="bbar__text">
          {status === "connecting"
            ? t("Verbindung zum Server wird aufgebaut.")
            : t("Keine Verbindung zum Server. Der Lauf der Agenten braucht das Backend.")}
        </span>
      </div>
    );
  }

  const working = state.team.find((a) => a.status === "working");
  const pm = state.team.find((a) => a.role === "pm");
  const openDecisions = state.decisions.filter((d) => !d.answer).length;
  const blocked = openDecisions > 0 ? t("Erst die Rückfrage im Board beantworten") : null;
  const open = state.feedback.filter((f) => f.iteration === state.iteration).length;
  const confirmedCount = state.members.filter((m) => state.confirmed.includes(m.id)).length;
  // No tickets in setup means the PM plan failed (or every ticket was deleted): start then plans again.
  const replan = state.tasks.length === 0;

  return (
    <div className="bbar">
      <span className={`bbar__chip bbar__chip--${state.phase}`}>
        <T k={PHASE_LABEL[state.phase]} />
      </span>

      {state.phase === "planning" && (
        <span className="bbar__text">
          <span className="bbar__pulse" aria-hidden="true" />
          {t("PM plant die Tickets …")}
          {pm?.step ? ` ${pm.name}: ${pm.step}` : ""}
        </span>
      )}

      {state.phase === "setup" && (
        <>
          <span className="bbar__text">
            {t(state.tasks.length === 1 ? "{n} Ticket geplant." : "{n} Tickets geplant.", { n: state.tasks.length })}{" "}
            {blocked ??
              (state.uploads.length === 0
                ? t("Weitere Kundennachrichten hochladen (Teams-, Slack-Export, Notizen) oder das Team starten.")
                : t(state.uploads.length === 1 ? "{n} Datei hochgeladen: {names}" : "{n} Dateien hochgeladen: {names}", {
                    n: state.uploads.length,
                    names: state.uploads.map((u) => u.name).join(", "),
                  }))}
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
              // Stop at the first refused file; its error stays visible.
              for (const file of files) if (!(await upload(file))) return;
            }}
          />
          <button type="button" className="btn btn--sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            <T k="Datei hochladen" />
          </button>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={busy || uploading || state.team.length === 0 || blocked !== null}
            title={blocked ?? (replan ? t("Der PM-Agent plant die Tickets noch einmal.") : undefined)}
            onClick={() => void start()}
          >
            <T k={replan ? "Planung erneut starten" : "Team starten"} />
          </button>
        </>
      )}

      {state.phase === "building" && (
        <>
          <span className="bbar__steps" aria-label={t("Fortschritt")}>
            {state.team.map((a) => (
              <span key={a.id} className={`bbar__step bbar__step--${a.status}`} style={{ borderColor: ROLES[a.role].color }} title={`${a.name} · ${ROLES[a.role].label}`}>
                {a.name}
              </span>
            ))}
          </span>
          <span className="bbar__text">
            {t("Iteration {n}", { n: state.iteration })}
            {working ? ` · ${working.name}: ${working.step ?? t("arbeitet")}` : ""}. {t("Fragen und Anmerkungen sind gesperrt, bis das Team fertig ist.")}
          </span>
        </>
      )}

      {state.phase === "review" && (
        <>
          <span className="bbar__text">
            {t("Version {n} ist fertig.", { n: state.iteration })}{" "}
            {t(open === 1 ? "{n} Anmerkung, {c} von {m} Mitgliedern haben bestätigt." : "{n} Anmerkungen, {c} von {m} Mitgliedern haben bestätigt.", {
              n: open,
              c: confirmedCount,
              m: state.members.length,
            })}
          </span>
          <a className="btn btn--sm btn--primary" href={`#/p/${projectId}/preview`}>
            <T k="In der Vorschau prüfen" />
          </a>
        </>
      )}

      {state.phase === "approved" && (
        <span className="bbar__text">{t("Version {n} wurde von allen bestätigt und ist freigegeben.", { n: state.iteration })}</span>
      )}

      {(actionError ?? state.error) && <p className="bbar__error">{actionError ?? state.error}</p>}
    </div>
  );
}
