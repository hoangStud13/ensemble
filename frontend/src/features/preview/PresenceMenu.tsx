import { useEffect, useRef, useState, type CSSProperties } from "react";
import { RoleIcon } from "../../components/RoleIcon";
import { T } from "../../components/T";
import { inkOn } from "../../lib/color";
import { EN } from "../../i18n";
import { useT } from "../../lib/i18n";
import { AGENT_STATUS } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import type { Agent } from "../../lib/types";
import { useRoomContext } from "../presence/usePresence";
import { Glyph } from "./glyphs";

export type View = "frontend" | "backend";

/** Anyone shown as a round initials avatar: a mocked person or a team member. */
export interface Face {
  name: string;
  color: string;
  initials?: string;
  /** Text colour on top of `color`; derived from it when missing */
  ink?: string;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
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

/** Is the team member in the Preview, in the same view as you? */
export function isHere(m: TeamMember, view: View): boolean {
  return m.tab === "preview" && (!m.activityVars?.view || (m.activityVars.view === "Backend") === (view === "backend"));
}

/** Jump to where a colleague is: their workspace tab, or their view inside the Preview. */
export function followTarget(m: TeamMember): { tab: string } | { view: View } {
  if (m.tab && m.tab !== "preview") return { tab: m.tab };
  return { view: m.activityVars?.view === "Backend" ? "backend" : "frontend" };
}

/** One row of "Wer arbeitet woran": avatar, name, what the person does, and where to find them. */
export function TeamRow({ m, view, onFollow, size = 28 }: { m: TeamMember; view: View; onFollow: (m: TeamMember) => void; size?: number }) {
  const t = useT();
  return (
    <div className={`ws-pmenu__row ${m.online ? "" : "ws-pmenu__row--off"}`} data-member={m.name} style={{ "--peer": m.color } as CSSProperties}>
      <Avatar p={m} size={size} />
      <span className="ws-pmenu__text">
        <b>
          {m.name}
          {m.me && <span className="ws-muted"> {t("(du)")}</span>}
        </b>
        <span>{m.online && m.activity ? t(m.activity, m.activityVars) : t("offline")}</span>
      </span>
      {m.me || !m.online ? null : isHere(m, view) ? (
        <span className="ws-pmenu__side">
          <T k="hier" />
        </span>
      ) : (
        <button type="button" className="ws-link" onClick={() => onFollow(m)}>
          <T k="öffnen →" />
        </button>
      )}
    </div>
  );
}

/** One row per agent that is busy right now: role icon, current step and status. */
export function AgentRows({ agents }: { agents: Agent[] }) {
  const t = useT();
  const busy = agents.filter((a) => a.status !== "idle");
  if (busy.length === 0) return <p className="ws-pmenu__empty ws-muted">{t("Alle Agenten sind gerade frei.")}</p>;
  return (
    <>
      {busy.map((a) => (
        <div key={a.id} className="ws-pmenu__row" data-agent={a.role}>
          <RoleIcon role={a.role} size={28} />
          <span className="ws-pmenu__text">
            <b>{a.name}</b>
            <span>{a.step && Object.hasOwn(EN, a.step) ? t(a.step) : a.step ?? t(AGENT_STATUS[a.status])}</span>
          </span>
          <span className={`ws-pmenu__state ws-pmenu__state--${a.status}`}>
            <T k={AGENT_STATUS[a.status]} />
          </span>
        </div>
      ))}
    </>
  );
}

/** Top-right presence button of the frontend view: the real team and the busy agents, with what everybody does. */
export function PresenceMenu({ view, agents, onFollow }: { view: View; agents: Agent[]; onFollow: (m: TeamMember) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const team = useTeam();
  const { status, max } = useRoomContext();
  const t = useT();
  const online = team.filter((m) => m.online);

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

  const follow = (m: TeamMember) => {
    setOpen(false);
    onFollow(m);
  };

  return (
    <div className="ws-pmenu" ref={rootRef}>
      <button
        type="button"
        className="ws-pmenu__btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Wer arbeitet woran, {n} online", { n: online.length })}
      >
        <span className="ws-pmenu__avs">
          {online.slice(0, 5).map((m) => (
            <Avatar key={m.id} p={m} size={28} ring="var(--ws-chip)" />
          ))}
        </span>
        <span className={`ws-pmenu__live ws-pmenu__live--${status}`}>
          <span className="ws-dot" />
          <T k="{n} online" vars={{ n: online.length }} />
        </span>
        <span className={`ws-chevron ${open ? "ws-chevron--open" : ""}`}>
          <Glyph.Chevron open={false} />
        </span>
      </button>

      {open && (
        <div className="ws-pmenu__pop" role="region" aria-label={t("Wer arbeitet woran")}>
          <p className="ws-label">{t("Wer arbeitet woran")}</p>
          {team.map((m) => (
            <TeamRow key={m.id} m={m} view={view} onFollow={follow} />
          ))}
          <p className="ws-label ws-pmenu__sub">{t("Agenten")}</p>
          <AgentRows agents={agents} />
          <p className="ws-pmenu__foot">
            {status === "online"
              ? t("Live-Raum verbunden, {n}/{max} Fenster", { n: online.filter((m) => m.live || m.me).length, max })
              : status === "full"
                ? t("Raum voll, maximal {max} Personen.", { max })
                : status === "connecting"
                  ? t("Verbinde…")
                  : t("Keine Verbindung zum Live-Raum.")}
          </p>
        </div>
      )}
    </div>
  );
}
