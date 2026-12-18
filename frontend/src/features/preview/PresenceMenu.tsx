import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PeerInfo, View } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { initials } from "../../components/Topbar";
import { inkOn } from "../../lib/color";
import { AGENT_STATUS, ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import type { Presence } from "../presence/usePresence";
import { ELEMENT_LABEL } from "./BookingDemo";
import { NODE_LABEL, ROLE_NODE } from "./flow";
import { ROLE_ELEMENT, VIEW_LABEL, areaLabel } from "./labels";

const STATUS_TEXT = { connecting: "Verbinde…", online: "live", full: "Raum voll", offline: "Offline" } as const;

interface Props {
  presence: Presence;
  me: string;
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

/**
 * Top-right presence button. Who works on what is only shown after a click (F03, F05).
 */
export function PresenceMenu({ presence, me, view, agents, onShowView }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { status, self, peers, max, myArea } = presence;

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

  const selfInfo: PeerInfo | null = self ? { ...self, view, area: myArea } : null;
  const humans = selfInfo ? [selfInfo, ...peers] : [];
  const busy = agents.filter((a) => a.status !== "idle");

  return (
    <div className="pmenu" ref={rootRef}>
      <button
        className={`pmenu__btn ${open ? "pmenu__btn--open" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Wer arbeitet woran"
      >
        <ul className="avatars">
          {humans.length === 0 ? (
            <li className="avatar avatar--self">{initials(me)}</li>
          ) : (
            humans.slice(0, 5).map((p) => (
              <li key={p.id} className="avatar" style={{ background: p.color, color: inkOn(p.color) }}>
                {initials(p.name)}
              </li>
            ))
          )}
        </ul>
        <span className={`status status--${status}`}>
          <span className="status__dot" />
          {status === "online" ? `${humans.length}/${max} live` : STATUS_TEXT[status]}
        </span>
        <Chevron open={open} />
      </button>

      {open && (
        <div className="pmenu__pop" role="dialog" aria-label="Wer arbeitet woran">
          <h4>Wer arbeitet woran</h4>

          <p className="pmenu__label">Personen</p>
          {humans.length === 0 ? (
            <p className="small muted">
              {status === "full" ? `Raum voll – maximal ${max} Personen.` : "Keine Verbindung zum Live-Raum."}
            </p>
          ) : (
            <ul className="pmenu__list">
              {humans.map((p) => {
                const isSelf = p.id === self?.id;
                const where = areaLabel(p.view, p.area);
                return (
                  <li key={p.id}>
                    <span className="avatar" style={{ background: p.color, color: inkOn(p.color) }}>
                      {initials(p.name)}
                    </span>
                    <span className="pmenu__text">
                      <b>
                        {p.name}
                        {isSelf && <span className="muted"> (du)</span>}
                      </b>
                      <span className="small muted">
                        {VIEW_LABEL[p.view]} · {where ?? "schaut sich um"}
                      </span>
                    </span>
                    {p.view === view ? (
                      <span className="pmenu__here">hier</span>
                    ) : (
                      <button
                        className="btn btn--sm btn--ghost"
                        onClick={() => {
                          onShowView(p.view);
                          setOpen(false);
                        }}
                      >
                        Ansehen
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <p className="pmenu__label">Agenten</p>
          {busy.length === 0 ? (
            <p className="small muted">Alle Agenten sind gerade frei.</p>
          ) : (
            <ul className="pmenu__list">
              {busy.map((a) => {
                const node = ROLE_NODE[a.role];
                const where = view === "backend" && node ? NODE_LABEL[node] : ELEMENT_LABEL[ROLE_ELEMENT[a.role]];
                return (
                  <li key={a.id}>
                    <span className="role-dot" style={{ background: ROLES[a.role].color }}>
                      <Icon name={ROLES[a.role].icon} size={14} />
                    </span>
                    <span className="pmenu__text">
                      <b>{a.name}</b>
                      <span className="small muted">
                        {a.step ?? AGENT_STATUS[a.status]} · {where}
                      </span>
                    </span>
                    <span
                      className={`pmenu__state pmenu__state--${a.status}`}
                      style={{ "--role": ROLES[a.role].color } as CSSProperties}
                    >
                      {AGENT_STATUS[a.status]}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
