import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useBuild } from "../../lib/build";
import { Glyph } from "./glyphs";
import { Avatar, faceOf } from "./PresenceMenu";
import { selectionPrefix, type Selection } from "./inspect";
import { SideSection, type Reveal } from "./SidePanel";

const PHASE_TITLE = {
  planning: "Der PM plant die Tickets",
  setup: "Noch nicht gestartet",
  building: "Das Team baut",
  review: "Bereit zur Prüfung",
  approved: "Freigegeben",
} as const;

const time = (at: number) => new Date(at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" });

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
  const { state, me, meId, busy, actionError, sendFeedback, ask, confirm } = useBuild();
  const [collapsed, setCollapsed] = useState(false);
  const [notesOpen, setNotesOpen] = useState(true);
  const [aiOpen, setAiOpen] = useState(true);
  const [note, setNote] = useState("");
  const [question, setQuestion] = useState("");
  const noteRef = useRef<HTMLInputElement>(null);
  const aiRef = useRef<HTMLInputElement>(null);

  // Toolbar buttons (Kommentar, AI fragen): unfold the section first, then focus its input.
  useEffect(() => {
    if (!reveal) return;
    setCollapsed(false);
    if (reveal.target === "comment") setNotesOpen(true);
    else setAiOpen(true);
    const frame = requestAnimationFrame(() => (reveal.target === "comment" ? noteRef : aiRef).current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  if (collapsed) {
    return (
      <aside className="ws-side ws-side--rail" aria-label="Status, Anmerkungen und AI">
        <button type="button" className="ws-nav__toggle ws-flip" aria-label="Seitenleiste ausklappen" onClick={() => setCollapsed(false)}>
          <Glyph.Panel collapsed />
        </button>
      </aside>
    );
  }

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
  const locked = phase === "building" ? "Gesperrt, bis das Team fertig ist." : "Erst möglich, wenn das Team eine Version gebaut hat.";

  // The text stays in the field until the server took it, so nothing typed is lost on an error.
  const sendNote = async () => {
    const text = note.trim();
    if (!text || !open) return;
    // A note on a picked element says where it belongs, for the people and for the agents.
    if (await sendFeedback(selection ? selectionPrefix(selection) + text : text)) setNote((n) => (n.trim() === text ? "" : n));
  };

  const sendQuestion = async () => {
    const text = question.trim();
    if (!text || !open) return;
    if (await ask(text)) setQuestion((q) => (q.trim() === text ? "" : q));
  };

  return (
    <aside className="ws-side" aria-label="Status, Anmerkungen und AI">
      <div className="ws-side__top">
        <button type="button" className="ws-nav__toggle ws-flip" aria-label="Seitenleiste einklappen" onClick={() => setCollapsed(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
        <span>Details</span>
      </div>

      {selection && (
        <SideSection title={<span className="ws-label">Ausgewählt</span>}>
          <p className="ws-side__title ws-side__title--tight">{selection.label}</p>
          <p className="ws-hint">{[selection.page, selection.section].filter(Boolean).join(" › ")}</p>
          <p className="ws-hint">{open ? "Eine Anmerkung bezieht sich jetzt auf dieses Element." : "Anmerkungen dazu sind möglich, sobald das Team fertig ist."}</p>
          <button type="button" className="ws-link" onClick={onClearSelection}>
            Auswahl aufheben
          </button>
        </SideSection>
      )}

      <SideSection title={<span className="ws-label">Status</span>}>
        <p className="ws-side__title">
          {PHASE_TITLE[phase]}
          {state && state.iteration > 0 ? ` · Version ${state.iteration}` : ""}
        </p>
        {state && (state.iteration > 0 || phase === "planning") && (
          <div className="ws-team">
            {state.team.map((a) => (
              <div key={a.id} className="ws-team__row">
                <span className={`ws-state ws-state--${a.status}`} />
                <span className="ws-team__name">{a.name}</span>
                <span className="ws-muted ws-team__step">{a.status === "working" ? (a.step ?? "arbeitet") : a.status === "done" ? "fertig" : a.status === "waiting" ? "wartet auf Antwort" : "bereit"}</span>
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
            Anmerkungen <span className="ws-side__muted">· {notes.length}</span>
          </>
        }
      >
        {notes.length === 0 && (
          <p className="ws-hint">
            {review ? "Noch keine Anmerkung zu dieser Version." : phase === "approved" ? "Diese Version ist freigegeben. Eine neue Anmerkung öffnet die Durchsicht wieder." : locked}
          </p>
        )}
        {notes.map((f) => (
          <div key={f.id} className="ws-comment">
            <Avatar p={faceOf(f.by)} size={26} />
            <div>
              <b>{f.by}</b> <span className="ws-comment__time">{time(f.at)}</span>
              <p>{f.text}</p>
            </div>
          </div>
        ))}
        <div className="ws-row">
          <label htmlFor="ws-comment-input" className="ws-sr">
            Anmerkung schreiben
          </label>
          <input
            id="ws-comment-input"
            ref={noteRef}
            className="ws-input"
            placeholder={selection && open ? "Anmerkung zu diesem Element" : review ? "Was soll das Team verbessern?" : phase === "approved" ? "Anmerkung öffnet die Durchsicht wieder" : "Gesperrt"}
            value={note}
            disabled={!open}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={onEnter(() => void sendNote())}
          />
          <button type="button" className="ws-send" disabled={!open || busy} onClick={() => void sendNote()}>
            Senden
          </button>
        </div>
      </SideSection>

      <SideSection
        title={
          <>
            Bestätigen{" "}
            <span className="ws-side__muted">
              · {members.filter((m) => confirmed.includes(m.id)).length}/{members.length}
            </span>
          </>
        }
      >
        <div className="ws-team">
          {members.map((m) => (
            <div key={m.id} className="ws-team__row">
              <Avatar p={faceOf(m.name)} size={24} />
              <span className="ws-team__name">
                {m.id === meId ? `${m.name} (du)` : m.name}
                <span className="ws-muted">{present.includes(m.id) ? " · online" : " · offline"}</span>
              </span>
              <span className={confirmed.includes(m.id) ? "ws-ok" : "ws-muted"}>{confirmed.includes(m.id) ? "bestätigt" : "offen"}</span>
            </div>
          ))}
        </div>
        <button type="button" className="ws-confirm" disabled={!review || mine || busy} onClick={() => void confirm()}>
          {mine ? "Du hast bestätigt" : "Bestätigen"}
        </button>
        <p className="ws-hint">
          {!review
            ? phase === "approved"
              ? "Alle haben bestätigt. Die Version ist freigegeben."
              : locked
            : mine && waiting.length > 0
              ? `Warten auf ${waiting.join(", ")}.`
              : notes.length > 0
                ? "Wenn alle Mitglieder bestätigt haben, baut das Team die nächste Version mit euren Anmerkungen. Eine neue Anmerkung setzt die Bestätigungen zurück."
                : "Alle Mitglieder müssen bestätigen, auch wer gerade offline ist. Ohne Anmerkungen ist die Version dann freigegeben."}
        </p>
      </SideSection>

      <SideSection
        grow
        open={aiOpen}
        onToggle={setAiOpen}
        title={
          <>
            <span className="ws-ai-icon">
              <Glyph.Sparkle size={12} />
            </span>
            AI-Assistent
          </>
        }
      >
        {(state?.questions.length ?? 0) === 0 && <p className="ws-hint">{open ? "Frag das Team etwas zur gebauten Seite." : locked}</p>}
        {state?.questions.map((q) => (
          <div key={q.id} className="ws-thread">
            <div className="ws-msg ws-msg--me">
              {q.by !== me && <b>{q.by}: </b>}
              {q.text}
            </div>
            <div className="ws-msg ws-msg--ai">{q.answer ?? "Das Team antwortet …"}</div>
          </div>
        ))}
        <div className="ws-row ws-row--end">
          <label htmlFor="ws-ai-input" className="ws-sr">
            Frage an das Team
          </label>
          <input
            id="ws-ai-input"
            ref={aiRef}
            className="ws-input ws-input--ai"
            placeholder={open ? "Frage zur Seite stellen" : "Gesperrt"}
            value={question}
            disabled={!open}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={onEnter(() => void sendQuestion())}
          />
          <button type="button" className="ws-ask" disabled={!open || busy} onClick={() => void sendQuestion()}>
            An AI senden
          </button>
        </div>
      </SideSection>
    </aside>
  );
}
