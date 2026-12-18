import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { View } from "../../../../shared/protocol";
import { PersonAvatar } from "../../components/AgentAvatar";
import { RoleIcon } from "../../components/RoleIcon";
import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { AGENT_STATUS, ROLES } from "../../lib/roles";
import { useTeam, type TeamMember } from "../../lib/team";
import type { Agent } from "../../lib/types";
import { useRoomContext, type Presence } from "../presence/usePresence";
import { ROLE_NODE, nodeLabel } from "./flow";
import { ROLE_ELEMENT, elementLabel } from "./labels";

const STATUS_TEXT = { connecting: "Verbinde…", online: "live", full: "Raum voll", offline: "Offline" } as const;

/** Name of each workspace tab (same keys as the workspace tabs). */
const TAB_LABEL: Record<string, string> = {
  board: "Board",
  preview: "Vorschau",
  brain: "Second Brain",
  customer: "Kunde",
  log: "Protokoll",
};

interface Props {
  presence: Presence;
  projectId: string;
  view: View;
  agents: Agent[];
  onShowView: (view: View) => void;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={`chevron ${open ? "chevron--open" : ""}`} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Avatar with the person's color as ring and an online dot. */
function Person({ m, size }: { m: TeamMember; size: number }) {
  return (
    <span className={`pmenu__person ${m.online ? "pmenu__person--on" : ""}`} style={{ "--person": m.color } as CSSProperties}>
      <PersonAvatar name={m.name} seed={m.seed} size={size} />
      <i className="pmenu__dot" />
    </span>
  );
}

/**
 * Top-right presence button: the whole team (you, colleagues, live peers) and the busy agents,
 * with what everybody is doing right now (F03, F05). Details only after a click.
 */
export function PresenceMenu({ presence, projectId, view, agents, onShowView }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { status, max } = presence;
  const team = useTeam();
  const room = useRoomContext();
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

  const online = team.filter((m) => m.online);
  const busy = agents.filter((a) => a.status !== "idle");

  /** Jump to where a colleague is: their tab, or their view inside the Preview. */
  const follow = (m: TeamMember) => {
    setOpen(false);
    if (m.tab && m.tab !== "preview") location.hash = `/p/${projectId}/${m.tab}`;
    else if (m.activityVars?.view === "Backend") onShowView("backend");
    else onShowView("frontend");
  };
  const isHere = (m: TeamMember) =>
    m.tab === "preview" && (!m.activityVars?.view || (m.activityVars.view === "Backend") === (view === "backend"));

  return (
    <div className="pmenu" ref={rootRef}>
      <button
        className={`pmenu__btn ${open ? "pmenu__btn--open" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Wer arbeitet woran")}
        title={t("Wer arbeitet woran")}
      >
        <span className="pmenu__stack">
          {online.slice(0, 4).map((m) => (
            <Person key={m.id} m={m} size={26} />
          ))}
        </span>
        <span className={`status status--${status}`}>
          <span className="status__dot" />
          <T k="{n} online" vars={{ n: online.length }} />
        </span>
        <Chevron open={open} />
      </button>

      {open && (
        <div className="pmenu__pop" role="dialog" aria-label={t("Wer arbeitet woran")}>
          <h4>{t("Wer arbeitet woran")}</h4>

          <p className="pmenu__label">{t("Team")}</p>
          <ul className="pmenu__list pmenu__team">
            {team.map((m) => (
              <li key={m.id} data-member={m.name} className={m.online ? "" : "pmenu__off"}>
                <Person m={m} size={30} />
                <span className="pmenu__text">
                  <b>
                    {m.name}
                    {m.me && <span className="muted"> {t("(du)")}</span>}
                    {m.title && <span className="pmenu__title">{t(m.title)}</span>}
                  </b>
                  <span className="small muted">
                    {m.online && m.activity ? t(m.activity, m.activityVars) : t("offline")}
                  </span>
                </span>
                {m.me || !m.online ? null : isHere(m) ? (
                  <span className="pmenu__here">
                    <T k="hier" />
                  </span>
                ) : (
                  <button className="btn btn--sm btn--ghost" onClick={() => follow(m)} title={t(TAB_LABEL[m.tab ?? "board"] ?? "Board")}>
                    <T k="Ansehen" />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <p className="pmenu__label">{t("Agenten")}</p>
          {busy.length === 0 ? (
            <p className="small muted">{t("Alle Agenten sind gerade frei.")}</p>
          ) : (
            <ul className="pmenu__list">
              {busy.map((a) => {
                const node = ROLE_NODE[a.role];
                const where = view === "backend" && node ? nodeLabel(node) : elementLabel(ROLE_ELEMENT[a.role]);
                return (
                  <li key={a.id}>
                    <RoleIcon role={a.role} size={24} />
                    <span className="pmenu__text">
                      <b>{a.name}</b>
                      <span className="small muted">
                        {a.step ?? t(AGENT_STATUS[a.status])}, {where}
                      </span>
                    </span>
                    <span
                      className={`pmenu__state pmenu__state--${a.status}`}
                      style={{ "--role": ROLES[a.role].color } as CSSProperties}
                    >
                      <T k={AGENT_STATUS[a.status]} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="pmenu__live small muted">
            <span className={`status status--${status}`}>
              <span className="status__dot" />
            </span>
            {status === "online"
              ? t("Live-Raum verbunden, {n}/{max} Fenster", { n: room.peers.length + 1, max })
              : status === "full"
                ? t("Raum voll, maximal {max} Personen.", { max })
                : status === "connecting"
                  ? t(STATUS_TEXT.connecting)
                  : t("Keine Verbindung zum Live-Raum.")}
          </p>
        </div>
      )}
    </div>
  );
}
