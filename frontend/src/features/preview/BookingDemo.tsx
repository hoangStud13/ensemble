import { useState, type CSSProperties, type ReactNode } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import { inkOn } from "../../lib/color";
import { useT } from "../../lib/i18n";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import { BISTRO_PHONE, GUESTS_MAX, GUESTS_MIN, MODE_LABEL, bookingMode } from "./rule";

/** Elements of the demo that can be pointed at (Point & Speak) or carry agent badges. Labels are our UI: translate them. */
export type ElementId = "header" | "date" | "time" | "guests" | "name" | "submit" | "hint";

export const ELEMENT_LABEL: Record<ElementId, string> = {
  header: "Überschrift",
  date: "Datumsfeld",
  time: "Uhrzeit-Auswahl",
  guests: "Gästeauswahl (Stepper)",
  name: "Namensfeld",
  submit: "Buchungsbereich",
  hint: "Hinweis zur Buchungsregel",
};

/** Order of the elements in the layer list. */
export const ELEMENT_ORDER: ElementId[] = ["header", "date", "time", "guests", "name", "hint", "submit"];

export interface PickHandlers {
  pointMode: boolean;
  selected: ElementId | null;
  badges: Partial<Record<ElementId, Agent[]>>;
  /** People currently pointing at each element (F03). */
  people: Partial<Record<ElementId, PeerInfo[]>>;
  commentCount: Partial<Record<ElementId, number>>;
  /** Point & Speak click: opens the popover. */
  onPick: (id: ElementId, el: HTMLElement) => void;
  /** Normal click: selects the element for the side panel. The page keeps working. */
  onSelect: (id: ElementId) => void;
}

function Pick({ id, h, children }: { id: ElementId; h: PickHandlers; children: ReactNode }) {
  const agents = h.badges[id] ?? [];
  const people = h.people[id] ?? [];
  const comments = h.commentCount[id] ?? 0;
  const lead = people[0];
  const t = useT();
  return (
    <div
      className={`pick ${h.selected === id ? "pick--selected" : ""} ${lead ? "pick--peer" : ""}`}
      style={lead ? ({ "--peer": lead.color, "--peer-ink": inkOn(lead.color) } as CSSProperties) : undefined}
      data-label={t(ELEMENT_LABEL[id])}
      data-area={id}
      onClickCapture={(e) => {
        if (!h.pointMode) {
          h.onSelect(id);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        h.onPick(id, e.currentTarget);
      }}
    >
      {children}
      {lead && (
        <span className="pick__peer">{people.length > 1 ? `${lead.name} +${people.length - 1}` : lead.name}</span>
      )}
      {comments > 0 && (
        <span className="pick__pin" title={comments === 1 ? t("1 Kommentar") : t("{n} Kommentare", { n: comments })}>
          {comments}
        </span>
      )}
      {agents.length > 0 && (
        <div className="pick__agents">
          {agents.map((a) => (
            <span
              key={a.id}
              className={`agent-tag ${a.status === "working" ? "agent-tag--working" : ""}`}
              style={{ "--role": ROLES[a.role].color } as CSSProperties}
              title={`${a.name}: ${a.step ?? ""}`}
            >
              <span className="agent-tag__dot" />
              <b>{a.name}</b>
              <span className="agent-tag__step">{a.step ?? (a.status === "waiting" ? t("Wartet") : t("Arbeitet"))}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const TIMES = ["11:30", "12:00", "12:30", "13:00", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30"];

function tomorrow(): string {
  const d = new Date(Date.now() + 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Interactive mock of the Bistro Wien reservation widget. It is the customer's German website, so it stays German in both UI languages. */
export function BookingDemo({ h }: { h: PickHandlers }) {
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState("19:00");
  const [guests, setGuests] = useState(2);
  const [name, setName] = useState("");
  const [sent, setSent] = useState(false);
  const mode = bookingMode(guests);

  const change = (n: number) => {
    setGuests(Math.min(GUESTS_MAX, Math.max(GUESTS_MIN, n)));
    setSent(false);
  };

  const when = new Date(`${date}T${time}`).toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="bistro">
      <Pick id="header" h={h}>
        <header className="bistro__head">
          <span className="bistro__logo">BW</span>
          <div>
            <h2>Tisch reservieren</h2>
            <p>Bistro Wien, Gumpendorfer Straße 12, 1060 Wien</p>
          </div>
        </header>
      </Pick>

      {sent ? (
        <div className="bistro__done">
          <div className="bistro__check">✓</div>
          {mode === "direct" ? (
            <>
              <h3>Reservierung bestätigt</h3>
              <p>
                {name || "Gast"}, wir freuen uns auf Sie am {when} um {time} Uhr – Tisch für {guests}{" "}
                {guests === 1 ? "Person" : "Personen"}.
              </p>
            </>
          ) : (
            <>
              <h3>Anfrage gesendet</h3>
              <p>
                Danke, {name || "Gast"}! Wir prüfen Ihre Anfrage für {guests} Personen am {when} um {time} Uhr und melden
                uns innerhalb von 24 Stunden.
              </p>
            </>
          )}
          <button className="bistro__btn bistro__btn--ghost" onClick={() => setSent(false)}>
            Neue Reservierung
          </button>
        </div>
      ) : (
        <form
          className="bistro__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode !== "phone") setSent(true);
          }}
        >
          <div className="bistro__grid">
            <Pick id="date" h={h}>
              <label className="bistro__field">
                <span>Datum</span>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </label>
            </Pick>
            <Pick id="time" h={h}>
              <label className="bistro__field">
                <span>Uhrzeit</span>
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  {TIMES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            </Pick>
          </div>

          <Pick id="guests" h={h}>
            <div className="bistro__field">
              <span>Gäste</span>
              <div className="stepper">
                <button type="button" onClick={() => change(guests - 1)} disabled={guests <= GUESTS_MIN} aria-label="Weniger">
                  −
                </button>
                <output>
                  {guests} {guests === 1 ? "Person" : "Personen"}
                </output>
                <button type="button" onClick={() => change(guests + 1)} disabled={guests >= GUESTS_MAX} aria-label="Mehr">
                  +
                </button>
              </div>
            </div>
          </Pick>

          <Pick id="name" h={h}>
            <label className="bistro__field">
              <span>Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vor- und Nachname" required={mode !== "phone"} />
            </label>
          </Pick>

          <Pick id="hint" h={h}>
            <p className={`bistro__hint bistro__hint--${mode}`}>
              {mode === "direct" && "Bis 6 Personen bestätigen wir sofort."}
              {mode === "request" && "Ab 7 Personen prüfen wir Ihre Anfrage persönlich."}
              {mode === "phone" && "Für Gruppen ab 13 Personen planen wir gerne telefonisch mit Ihnen."}
            </p>
          </Pick>

          <Pick id="submit" h={h}>
            {mode === "phone" ? (
              <a className="bistro__btn bistro__btn--phone" href={`tel:${BISTRO_PHONE.replace(/\s/g, "")}`}>
                ☎ {BISTRO_PHONE}
              </a>
            ) : (
              <button className="bistro__btn" type="submit">
                {MODE_LABEL[mode]}
              </button>
            )}
          </Pick>
        </form>
      )}
    </div>
  );
}
