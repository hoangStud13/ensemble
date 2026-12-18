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
import { Glyph } from "./glyphs";
import { ROLE_ELEMENT, VIEW_LABEL, areaLabel } from "./labels";

const STATUS_TEXT = { connecting: "Verbinde…", online: "live", full: "Raum voll", offline: "Offline" } as const;

interface Props {
  presence: Presence;
  me: string;
  view: View;
  agents: Agent[];
  onShowView: (view: View) => void;
}

function Avatar({ p, size }: { p: PeerInfo; size?: number }) {
  return (
    <span
      className="pv-av"
      style={{ background: p.color, color: inkOn(p.color), ...(size ? { width: size, height: size } : {}) }}
    >
      {initials(p.name)}
    </span>
  );
}

/** Top-right presence button. Who works on what is only shown after a click (F03, F05). */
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
        type="button"
        className="pmenu__btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Wer arbeitet woran, ${humans.length} von ${max} online`}
      >
        <span className="pmenu__avs">
          {humans.length === 0 ? (
            <span className="pv-av pv-av--me">{initials(me)}</span>
          ) : (
            humans.slice(0, 5).map((p) => <Avatar key={p.id} p={p} />)
          )}
        </span>
        <span className={`pmenu__live pmenu__live--${status}`}>
          <span className="pmenu__dot" />
          {status === "online" ? `${humans.length}/${max} live` : STATUS_TEXT[status]}
        </span>
        <Glyph.Chevron open={open} />
      </button>

      {open && (
        <div className="pmenu__pop" role="region" aria-label="Wer arbeitet woran">
          <p className="pv-label">Wer arbeitet woran</p>
          {humans.length === 0 && (
            <p className="pmenu__empty">
              {status === "full" ? `Raum voll – maximal ${max} Personen.` : "Keine Verbindung zum Live-Raum."}
            </p>
          )}
          {humans.map((p) => {
            const isSelf = p.id === self?.id;
            const where = areaLabel(p.view, p.area);
            const doing =
              p.view === view
                ? where
                  ? `${isSelf ? "siehst" : "bearbeitet"} ${where}`
                  : "schaut sich um"
                : `${VIEW_LABEL[p.view]}${where ? ` · ${where}` : ""}`;
            return (
              <div
                key={p.id}
                className={`pmenu__row ${isSelf ? "pmenu__row--self" : ""}`}
                style={{ "--peer": p.color } as CSSProperties}
              >
                <Avatar p={p} size={28} />
                <span className="pmenu__text">
                  <b>{isSelf ? "Du" : p.name}</b>
                  <span>{doing}</span>
                </span>
                {p.view === view ? (
                  <span className="pmenu__side">hier</span>
                ) : (
                  <button
                    type="button"
                    className="pmenu__link"
                    onClick={() => {
                      onShowView(p.view);
                      setOpen(false);
                    }}
                  >
                    öffnen →
                  </button>
                )}
              </div>
            );
          })}

          {busy.length > 0 && (
            <>
              <p className="pv-label pmenu__sub">Agenten</p>
              {busy.map((a) => {
                const node = ROLE_NODE[a.role];
                const where = view === "backend" && node ? NODE_LABEL[node] : ELEMENT_LABEL[ROLE_ELEMENT[a.role]];
                return (
                  <div key={a.id} className="pmenu__row">
                    <span className="pv-av pv-av--agent" style={{ background: ROLES[a.role].color }}>
                      <Icon name={ROLES[a.role].icon} size={14} />
                    </span>
                    <span className="pmenu__text">
                      <b>{a.name}</b>
                      <span>
                        {a.step ?? AGENT_STATUS[a.status]} · {where}
                      </span>
                    </span>
                    <span className="pmenu__side">{AGENT_STATUS[a.status]}</span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
