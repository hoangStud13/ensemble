import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Glyph } from "./glyphs";
import { ONLINE, PEOPLE, PRESENCE, ROOM_MAX, type Person } from "./mock";

export type View = "frontend" | "backend";

export function Avatar({ p, size, ring }: { p: Person; size: number; ring?: string }) {
  return (
    <span
      className="ws-av"
      style={{
        width: size,
        height: size,
        background: p.color,
        color: p.ink,
        fontSize: p.initials.length > 1 ? Math.max(10, size * 0.36) : Math.max(10, size * 0.42),
        ...(ring ? { border: `2px solid ${ring}` } : {}),
      }}
    >
      {p.initials}
    </span>
  );
}

/** Top-right presence button of the frontend view with the "Wer arbeitet woran" list. */
export function PresenceMenu({ onShowView }: { onShowView: (view: View) => void }) {
  // Open at first, as in the design.
  const [open, setOpen] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="ws-pmenu" ref={rootRef}>
      <button
        type="button"
        className="ws-pmenu__btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Wer arbeitet woran, ${ONLINE.length} von ${ROOM_MAX} online`}
      >
        <span className="ws-pmenu__avs">
          {ONLINE.map((id) => (
            <Avatar key={id} p={PEOPLE[id]} size={28} ring="var(--ws-chip)" />
          ))}
        </span>
        <span className="ws-pmenu__live">
          <span className="ws-dot" />
          {ONLINE.length}/{ROOM_MAX} live
        </span>
        <span className={`ws-chevron ${open ? "ws-chevron--open" : ""}`}>
          <Glyph.Chevron open={false} />
        </span>
      </button>

      {open && (
        <div className="ws-pmenu__pop" role="region" aria-label="Wer arbeitet woran">
          <p className="ws-label">Wer arbeitet woran</p>
          {PRESENCE.map((row) => {
            const p = PEOPLE[row.who];
            return (
              <div
                key={row.who}
                className={`ws-pmenu__row ${row.highlight ? "ws-pmenu__row--on" : ""}`}
                style={{ "--peer": p.color } as CSSProperties}
              >
                <Avatar p={p} size={28} />
                <span className="ws-pmenu__text">
                  <b>{p.name}</b>
                  <span>{row.doing}</span>
                </span>
                {row.open ? (
                  <button type="button" className="ws-link" onClick={() => onShowView(row.open!)}>
                    öffnen →
                  </button>
                ) : (
                  row.side && <span className="ws-pmenu__side">{row.side}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
