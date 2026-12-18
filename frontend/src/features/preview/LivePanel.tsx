import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useLang, useT } from "../../lib/i18n";
import { useTeam } from "../../lib/team";
import { Glyph } from "./glyphs";
import { Avatar, faceOf, type Face } from "./PresenceMenu";
import { selectionPrefix, type Selection } from "./inspect";
import { SideSection, type Reveal } from "./SidePanel";

const PHASE_TITLE = {
  planning: "Der PM plant die Tickets",
  setup: "Noch nicht gestartet",
  building: "Das Team baut",
  review: "Bereit zur Prüfung",
  approved: "Freigegeben",
} as const;

function onEnter(send: () => void) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") send();
  };
}

/**
 * Right column of the frontend view, fed by the server: status, notes on the current version,
 * the confirmation of everyone present and questions to the team. Notes and questions open
 * only when the team has finished its run. Every member has to confirm.
 */
export function LivePanel({ reveal, selection, onClearSelection }: { reveal: Reveal | null; selection: Selection | null; onClearSelection: () => void }) {
  const { state, meId, busy, actionError, sendFeedback, confirm } = useBuild();
  const team = useTeam();
  const t = useT();
  const lang = useLang();
  const [collapsed, setCollapsed] = useState(false);
  const [notesOpen, setNotesOpen] = useState(true);
  const [note, setNote] = useState("");
  const noteRef = useRef<HTMLInputElement>(null);

  // The note tool in the toolbar: unfold the section first, then focus its input.
  useEffect(() => {
    if (!reveal) return;
    setCollapsed(false);
    setNotesOpen(true);
    const frame = requestAnimationFrame(() => noteRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  if (collapsed) {
    return (
      <aside className="ws-side ws-side--rail" aria-label={t("Status, Anmerkungen und AI")}>
        <button type="button" className="ws-nav__toggle ws-flip" aria-label={t("Seitenleiste ausklappen")} onClick={() => setCollapsed(false)}>
          <Glyph.Panel collapsed />
        </button>
      </aside>
    );
  }

  const time = (at: number) => new Date(at).toLocaleTimeString(lang === "en" ? "en-GB" : "de-AT", { hour: "2-digit", minute: "2-digit" });
  // Members look the same as everywhere else in the project; a name that is no member (anymore) gets a stable colour.
  const faceById = (id: string, name: string): Face => team.find((m) => m.id === id) ?? faceOf(name);
  const faceByName = (name: string): Face => team.find((m) => m.name === name) ?? faceOf(name);

  const phase = state?.phase ?? "setup";
  const review = phase === "review";
  // Notes and questions are open once a version is built; a note after the release reopens the review.
  const open = review || phase === "approved";
  const notes = state ? state.feedback.filter((f) => f.iteration === state.iteration) : [];
  // Every member has to confirm, connected or not; confirmed and present hold user ids.
  const members = state?.members ?? [];
  const confirmed = state?.confirmed ?? [];
  const present = state?.present ?? [];
  const mine = confirmed.includes(meId);
  const waiting = members.filter((m) => !confirmed.includes(m.id)).map((m) => m.name);
  const locked = phase === "building" ? t("Gesperrt, bis das Team fertig ist.") : t("Erst möglich, wenn das Team eine Version gebaut hat.");

  // The text stays in the field until the server took it, so nothing typed is lost on an error.
  const sendNote = async () => {
    const text = note.trim();
    if (!text || !open) return;
    // A note on a picked element says where it belongs, for the people and for the agents.
    if (await sendFeedback(selection ? selectionPrefix(selection) + text : text)) setNote((n) => (n.trim() === text ? "" : n));
  };

  return (
    <aside className="ws-side" aria-label={t("Status, Anmerkungen und AI")}>
      <div className="ws-side__top">
        <button type="button" className="ws-nav__toggle ws-flip" aria-label={t("Seitenleiste einklappen")} onClick={() => setCollapsed(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
        <span>{t("Details")}</span>
      </div>

      {selection && (
        <SideSection title={<T k="Ausgewählt" />}>
          <p className="ws-side__title ws-side__title--tight">{selection.label}</p>
          <p className="ws-hint">{[selection.page, selection.section].filter(Boolean).join(" › ")}</p>
          <p className="ws-hint">{open ? t("Eine Anmerkung bezieht sich jetzt auf dieses Element.") : t("Anmerkungen dazu sind möglich, sobald das Team fertig ist.")}</p>
          <button type="button" className="ws-link" onClick={onClearSelection}>
            <T k="Auswahl aufheben" />
          </button>
        </SideSection>
      )}

      <SideSection title={<T k="Status" />}>
        <p className="ws-side__title">
          {t(PHASE_TITLE[phase])}
          {state && state.iteration > 0 ? ` · ${t("Version {n}", { n: state.iteration })}` : ""}
        </p>
        {state && (state.iteration > 0 || phase === "planning") && (
          <div className="ws-team">
            {state.team.map((a) => (
              <div key={a.id} className="ws-team__row">
                <span className={`ws-state ws-state--${a.status}`} />
                <span className="ws-team__name">{a.name}</span>
                <span className="ws-muted ws-team__step">
                  {a.status === "working" ? (a.step ?? t("arbeitet")) : a.status === "done" ? t("fertig") : a.status === "waiting" ? t("wartet auf Antwort") : t("bereit")}
                </span>
              </div>
            ))}
          </div>
        )}
        {state?.error && <p className="ws-error">{state.error}</p>}
        {actionError && <p className="ws-error">{actionError}</p>}
      </SideSection>

      <SideSection
        open={notesOpen}
        onToggle={setNotesOpen}
        title={
          <>
            <T k="Anmerkungen" /> <span className="ws-side__muted">· {notes.length}</span>
          </>
        }
      >
        {notes.length === 0 && (
          <p className="ws-hint">
            {review
              ? t("Noch keine Anmerkung zu dieser Version.")
              : phase === "approved"
                ? t("Diese Version ist freigegeben. Eine neue Anmerkung öffnet die Durchsicht wieder.")
                : locked}
          </p>
        )}
        {notes.map((f) => (
          <div key={f.id} className="ws-comment">
            <Avatar p={faceByName(f.by)} size={26} />
            <div>
              <b>{f.by}</b> <span className="ws-comment__time">{time(f.at)}</span>
              <p>{f.text}</p>
            </div>
          </div>
        ))}
        <div className="ws-row">
          <label htmlFor="ws-comment-input" className="ws-sr">
            {t("Anmerkung schreiben")}
          </label>
          <input
            id="ws-comment-input"
            ref={noteRef}
            className="ws-input"
            placeholder={t(
              selection && open
                ? "Anmerkung zu diesem Element"
                : review
                  ? "Was soll das Team verbessern?"
                  : phase === "approved"
                    ? "Anmerkung öffnet die Durchsicht wieder"
                    : "Gesperrt",
            )}
            value={note}
            disabled={!open}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={onEnter(() => void sendNote())}
          />
          <button type="button" className="ws-send" disabled={!open || busy} onClick={() => void sendNote()}>
            <T k="Senden" />
          </button>
        </div>
      </SideSection>

      <SideSection
        title={
          <>
            <T k="Bestätigen" />{" "}
            <span className="ws-side__muted">
              · {members.filter((m) => confirmed.includes(m.id)).length}/{members.length}
            </span>
          </>
        }
      >
        <div className="ws-team">
          {members.map((m) => (
            <div key={m.id} className="ws-team__row">
              <Avatar p={faceById(m.id, m.name)} size={24} />
              <span className="ws-team__name">
                {m.id === meId ? `${m.name} ${t("(du)")}` : m.name}
                <span className="ws-muted">{present.includes(m.id) ? ` · ${t("online")}` : ` · ${t("offline")}`}</span>
              </span>
              <span className={confirmed.includes(m.id) ? "ws-ok" : "ws-muted"}>{confirmed.includes(m.id) ? t("bestätigt") : t("offen")}</span>
            </div>
          ))}
        </div>
        <button type="button" className="ws-confirm" disabled={!review || mine || busy} onClick={() => void confirm()}>
          <T k={mine ? "Du hast bestätigt" : "Bestätigen"} />
        </button>
        <p className="ws-hint">
          {!review
            ? phase === "approved"
              ? t("Alle haben bestätigt. Die Version ist freigegeben.")
              : locked
            : mine && waiting.length > 0
              ? t("Warten auf {names}.", { names: waiting.join(", ") })
              : notes.length > 0
                ? t("Wenn alle Mitglieder bestätigt haben, baut das Team die nächste Version mit euren Anmerkungen. Eine neue Anmerkung setzt die Bestätigungen zurück.")
                : t("Alle Mitglieder müssen bestätigen, auch wer gerade offline ist. Ohne Anmerkungen ist die Version dann freigegeben.")}
        </p>
      </SideSection>

      {/* The assistant is switched off for now: shown greyed out, without input. */}
      <section className="ws-side__sec ws-side__sec--col ws-side__sec--off" aria-disabled="true">
        <h2 className="ws-side__fold ws-side__fold--static">
          <span className="ws-ai-icon">
            <Glyph.Sparkle size={12} />
          </span>
          <T k="AI-Assistent" />
        </h2>
        <p className="ws-hint">{t("Zurzeit nicht verfügbar.")}</p>
      </section>
    </aside>
  );
}
