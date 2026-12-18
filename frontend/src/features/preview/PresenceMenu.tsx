import { useEffect, useRef, useState } from "react";
import type { BuildState } from "../../../../shared/build";
import { Glyph } from "./glyphs";

export type View = "frontend" | "backend";

export interface Face {
  name: string;
  initials: string;
  color: string;
  /** Text colour on top of `color` */
  ink: string;
}

const COLORS: [string, string][] = [
  ["#F76B15", "#18181B"],
  ["#3E63DD", "#fff"],
  ["#30A46C", "#18181B"],
  ["#D6409F", "#18181B"],
  ["#8E4EC6", "#fff"],
  ["#12A594", "#18181B"],
];

/** A stable colour per name, so a person looks the same on every laptop. */
export function faceOf(name: string): Face {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const [color, ink] = COLORS[hash % COLORS.length]!;
  const initials = name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return { name, initials: initials || "?", color, ink };
}

export function Avatar({ p, size, ring }: { p: Pick<Face, "initials" | "color" | "ink">; size: number; ring?: string }) {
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

/** Top-right button: who is in the project right now and where they stand in the review. */
export function PresenceMenu({ state, me, meId }: { state: BuildState | null; me: string; meId: string }) {
  const [open, setOpen] = useState(false);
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

  // present and confirmed hold user ids; names come from the member list.
  const connected = state ? state.members.filter((m) => state.present.includes(m.id)) : [];
  const people = connected.length ? connected : [{ id: meId, name: me }];
  // Members that are not connected right now, shown as such so nobody wonders where they are.
  const offline = state ? state.members.filter((m) => !people.some((p) => p.id === m.id)) : [];
  const doing = (id: string): string => {
    if (!state) return "nicht verbunden";
    if (state.phase === "planning") return "wartet auf den Plan des PM";
    if (state.phase === "building") return "schaut dem Team zu";
    if (state.phase === "review") return state.confirmed.includes(id) ? "hat bestätigt" : `prüft Version ${state.iteration}`;
    if (state.phase === "approved") return "hat freigegeben";
    return "bereitet vor";
  };

  return (
    <div className="ws-pmenu" ref={rootRef}>
      <button
        type="button"
        className="ws-pmenu__btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Wer ist dabei, ${people.length} online`}
      >
        <span className="ws-pmenu__avs">
          {people.slice(0, 5).map((p) => (
            <Avatar key={p.id} p={faceOf(p.name)} size={28} ring="var(--ws-chip)" />
          ))}
        </span>
        <span className="ws-pmenu__live">
          <span className={`ws-dot ${state ? "" : "ws-dot--off"}`} />
          {state ? `${people.length} live` : "offline"}
        </span>
        <span className={`ws-chevron ${open ? "ws-chevron--open" : ""}`}>
          <Glyph.Chevron open={false} />
        </span>
      </button>

      {open && (
        <div className="ws-pmenu__pop" role="region" aria-label="Wer ist dabei">
          <p className="ws-label">Wer ist dabei</p>
          {people.map((p) => (
            <div key={p.id} className="ws-pmenu__row">
              <Avatar p={faceOf(p.name)} size={28} />
              <span className="ws-pmenu__text">
                <b>{p.id === meId ? `${p.name} (du)` : p.name}</b>
                <span>{doing(p.id)}</span>
              </span>
            </div>
          ))}
          {offline.map((m) => (
            <div key={m.id} className="ws-pmenu__row ws-pmenu__row--off" style={{ opacity: 0.55 }}>
              <Avatar p={faceOf(m.name)} size={28} />
              <span className="ws-pmenu__text">
                <b>{m.name}</b>
                <span>{state?.phase === "review" ? (state.confirmed.includes(m.id) ? "offline · hat bestätigt" : "offline · Bestätigung offen") : "offline"}</span>
              </span>
            </div>
          ))}
          {state && state.team.some((a) => a.status === "working") && (
            <>
              <p className="ws-label ws-pmenu__sub">Agenten</p>
              {state.team
                .filter((a) => a.status === "working")
                .map((a) => (
                  <div key={a.id} className="ws-pmenu__row">
                    <span className="ws-av ws-av--agent" style={{ width: 28, height: 28 }}>
                      <Glyph.Sparkle size={12} />
                    </span>
                    <span className="ws-pmenu__text">
                      <b>{a.name}</b>
                      <span>{a.step ?? "arbeitet"}</span>
                    </span>
                  </div>
                ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
