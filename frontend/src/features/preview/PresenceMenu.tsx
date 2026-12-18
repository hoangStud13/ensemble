import { useEffect, useRef, useState } from "react";
import type { BuildState } from "../../../../shared/build";
import { RoleIcon } from "../../components/RoleIcon";
import { T } from "../../components/T";
import type { BuildStatus } from "../../lib/build";
import { inkOn } from "../../lib/color";
import { useT } from "../../lib/i18n";
import { useTeam } from "../../lib/team";
import { Glyph } from "./glyphs";

export type View = "frontend" | "backend";

/** Anyone shown as a round initials avatar: a project member or the author of a note. */
export interface Face {
  name: string;
  color: string;
  initials?: string;
  /** Text colour on top of `color`; derived from it when missing */
  ink?: string;
}

const COLORS: [string, string][] = [
  ["#F76B15", "#18181B"],
  ["#3E63DD", "#fff"],
  ["#30A46C", "#18181B"],
  ["#D6409F", "#18181B"],
  ["#8E4EC6", "#fff"],
  ["#12A594", "#18181B"],
];

function initialsOf(name: string): string {
  const initials = name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return initials || "?";
}

/** A stable colour per name, so a person looks the same on every laptop. For names that are not a member (anymore). */
export function faceOf(name: string): Face {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const [color, ink] = COLORS[hash % COLORS.length]!;
  return { name, initials: initialsOf(name), color, ink };
}

export function Avatar({ p, size, ring }: { p: Face; size: number; ring?: string }) {
  const initials = p.initials ?? initialsOf(p.name);
  return (
    <span
      className="ws-av"
      style={{
        width: size,
        height: size,
        background: p.color,
        color: p.ink ?? inkOn(p.color),
        fontSize: initials.length > 1 ? Math.max(10, size * 0.36) : Math.max(10, size * 0.42),
        ...(ring ? { border: `2px solid ${ring}` } : {}),
      }}
    >
      {initials}
    </span>
  );
}

/** Top-right button: who is in the project right now and where they stand in the review. */
export function PresenceMenu({ status, state }: { status: BuildStatus; state: BuildState | null }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const team = useTeam();
  const t = useT();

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

  // The members of the project, you first; online comes from the server's open event streams.
  const people = team.filter((m) => m.online);
  // Members that are not connected right now, shown as such so nobody wonders where they are.
  const offline = team.filter((m) => !m.online);
  const doing = (id: string): string => {
    if (!state) return t("nicht verbunden");
    if (state.phase === "planning") return t("wartet auf den Plan des PM");
    if (state.phase === "building") return t("schaut dem Team zu");
    if (state.phase === "review") return state.confirmed.includes(id) ? t("hat bestätigt") : t("prüft Version {n}", { n: state.iteration });
    if (state.phase === "approved") return t("hat freigegeben");
    return t("bereitet vor");
  };
  const live = Boolean(state) && status === "online";

  return (
    <div className="ws-pmenu" ref={rootRef}>
      <button
        type="button"
        className="ws-pmenu__btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Wer ist dabei, {n} online", { n: people.length })}
      >
        <span className="ws-pmenu__avs">
          {people.slice(0, 5).map((m) => (
            <Avatar key={m.id} p={m} size={28} ring="var(--ws-chip)" />
          ))}
        </span>
        <span className={`ws-pmenu__live ws-pmenu__live--${live ? "online" : "offline"}`}>
          <span className="ws-dot" />
          {live ? <T k="{n} live" vars={{ n: people.length }} /> : <T k="offline" />}
        </span>
        <span className={`ws-chevron ${open ? "ws-chevron--open" : ""}`}>
          <Glyph.Chevron open={false} />
        </span>
      </button>

      {open && (
        <div className="ws-pmenu__pop" role="region" aria-label={t("Wer ist dabei")}>
          <p className="ws-label">{t("Wer ist dabei")}</p>
          {people.map((m) => (
            <div key={m.id} className="ws-pmenu__row" data-member={m.name}>
              <Avatar p={m} size={28} />
              <span className="ws-pmenu__text">
                <b>
                  {m.name}
                  {m.me && <span className="ws-muted"> {t("(du)")}</span>}
                </b>
                <span>{doing(m.id)}</span>
              </span>
            </div>
          ))}
          {offline.map((m) => (
            <div key={m.id} className="ws-pmenu__row ws-pmenu__row--off" data-member={m.name}>
              <Avatar p={m} size={28} />
              <span className="ws-pmenu__text">
                <b>{m.name}</b>
                <span>
                  {state?.phase === "review"
                    ? state.confirmed.includes(m.id)
                      ? t("offline · hat bestätigt")
                      : t("offline · Bestätigung offen")
                    : t("offline")}
                </span>
              </span>
            </div>
          ))}
          {state && state.team.some((a) => a.status === "working") && (
            <>
              <p className="ws-label ws-pmenu__sub">{t("Agenten")}</p>
              {state.team
                .filter((a) => a.status === "working")
                .map((a) => (
                  <div key={a.id} className="ws-pmenu__row" data-agent={a.role}>
                    <RoleIcon role={a.role} size={28} />
                    <span className="ws-pmenu__text">
                      <b>{a.name}</b>
                      <span>{a.step ?? t("arbeitet")}</span>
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
