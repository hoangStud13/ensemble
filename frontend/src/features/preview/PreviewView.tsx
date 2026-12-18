import { useRef, useState, type CSSProperties } from "react";
import { MeAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { initials } from "../../components/Topbar";
import { AGENT_STATUS, ROLES } from "../../lib/roles";
import { logEntry } from "../../lib/store";
import type { Agent, Role } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { CursorLayer } from "../cursors/CursorLayer";
import { useCursorPresence } from "../cursors/useCursorPresence";
import { BookingDemo, ELEMENT_LABEL, type ElementId, type PickHandlers } from "./BookingDemo";
import { PointSpeakPopover } from "./PointSpeakPopover";
import { ReviewPanel } from "./ReviewPanel";
import { userTicket } from "./ticket";
import "./preview.css";

/** Where in the preview each role is currently working. */
const ROLE_ELEMENT: Record<Role, ElementId> = {
  pm: "header",
  frontend: "guests",
  backend: "submit",
  qa: "hint",
};

const STATUS_TEXT = { connecting: "Verbinde…", online: "Live", full: "Raum voll", offline: "Offline" } as const;

function time(at: number): string {
  return new Date(at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" });
}

export function PreviewView({ project, update, me }: TabProps) {
  const { status, self, peers, bindCursor } = useCursorPresence(`project-${project.id}`);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [pointMode, setPointMode] = useState(false);
  const [selected, setSelected] = useState<{ id: ElementId; top: number; left: number } | null>(null);
  const [created, setCreated] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);

  const active = project.agents.filter((a) => a.status === "working" || a.status === "waiting");
  const badges: Partial<Record<ElementId, Agent[]>> = {};
  for (const a of active) (badges[ROLE_ELEMENT[a.role]] ??= []).push(a);

  const h: PickHandlers = {
    pointMode,
    selected: selected?.id ?? null,
    badges,
    onPick: (id, el) => {
      const stage = stageRef.current!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left - stage.left, stage.width - 336));
      setSelected({ id, top: r.bottom - stage.top + 8, left });
      setCreated("");
    },
  };

  const createTicket = (wish: string) => {
    if (!selected) return;
    const label = ELEMENT_LABEL[selected.id];
    const t = userTicket(
      project,
      `${label}: ${wish.slice(0, 60)}`,
      `Point & Speak in der Vorschau (bistro-wien.at/reservieren).\n\nElement: ${label}\nWunsch: ${wish}`,
    );
    update((p) => ({
      ...p,
      tickets: [...p.tickets, t],
      log: [...p.log, logEntry(me, `${me} hat ${t.key} per Point & Speak angelegt (${label})`, "zuweisung")],
    }));
    setSelected(null);
    setCreated(t.key);
  };

  const feed = [...project.log].sort((a, b) => b.at - a.at).slice(0, 6);
  const humans = self ? [self, ...peers] : [];

  return (
    <div className="preview">
      <CursorLayer peers={peers} bindCursor={bindCursor} />

      <div className="pv-toolbar card">
        <div className="pv-presence">
          <ul className="avatars">
            {humans.length === 0 ? (
              <li className="preview__me" title={me}>
                <MeAvatar name={me} size={30} />
              </li>
            ) : (
              humans.map((p) => (
                <li key={p.id} className="avatar" style={{ background: p.color }} title={p.id === self?.id ? `${p.name} (du)` : p.name}>
                  {initials(p.name)}
                </li>
              ))
            )}
          </ul>
          <span className={`status status--${status}`}>
            <span className="status__dot" />
            {STATUS_TEXT[status]}
            {status === "online" && ` · ${humans.length} im Raum`}
          </span>
        </div>

        <div className="pv-agents">
          {project.agents.map((a) => (
            <span
              key={a.id}
              className={`pv-agent pv-agent--${a.status}`}
              style={{ "--role": ROLES[a.role].color } as CSSProperties}
              title={a.files.join(", ")}
            >
              <span className="role-dot" style={{ background: ROLES[a.role].color }}>
                <Icon name={ROLES[a.role].icon} size={14} />
              </span>
              <span className="pv-agent__text">
                <b>{a.name}</b>
                <span>{a.step ?? AGENT_STATUS[a.status]}</span>
              </span>
            </span>
          ))}
        </div>

        <div className="pv-controls">
          <div className="seg">
            <button className={device === "desktop" ? "seg--on" : ""} onClick={() => setDevice("desktop")}>
              Desktop
            </button>
            <button className={device === "mobile" ? "seg--on" : ""} onClick={() => setDevice("mobile")}>
              Mobil
            </button>
          </div>
          <button
            className={`btn btn--sm ${pointMode ? "btn--primary" : ""}`}
            onClick={() => {
              setPointMode((v) => !v);
              setSelected(null);
            }}
          >
            <Icon name="ads_click" size={16} />
            Point &amp; Speak
          </button>
        </div>
      </div>

      <div className="pv-main">
        <div className="pv-stage" ref={stageRef}>
          {pointMode && (
            <p className="pv-banner">
              <Icon name="ads_click" size={16} />
              Element anklicken und den Wunsch per Sprache oder Klick beschreiben.
            </p>
          )}
          {created && (
            <p className="pv-banner pv-banner--ok">
              <Icon name="check_circle" size={16} />
              Ticket {created} im Backlog angelegt.
            </p>
          )}

          <div className={`browser browser--${device} ${pointMode ? "pv-point" : ""}`}>
            <div className="browser__bar">
              <span className="browser__dots">
                <i />
                <i />
                <i />
              </span>
              <span className="browser__url">
                <Icon name="key_vertical" size={13} />
                bistro-wien.at/reservieren
              </span>
              <span className="badge badge--ok">Vorschau</span>
            </div>
            <div className="browser__page">
              <BookingDemo h={h} />
            </div>
          </div>

          {selected && (
            <PointSpeakPopover
              key={selected.id}
              label={ELEMENT_LABEL[selected.id]}
              pos={selected}
              onClose={() => setSelected(null)}
              onCreate={createTicket}
            />
          )}
        </div>

        <aside className="pv-side">
          <ReviewPanel project={project} update={update} me={me} />

          <section className="card feed">
            <h3>
              <Icon name="browse_activity" size={16} /> Live-Aktivität
            </h3>
            {feed.length === 0 ? (
              <p className="small muted">Noch keine Einträge.</p>
            ) : (
              <ul>
                {feed.map((e) => (
                  <li key={e.id}>
                    <span className={`feed__kind feed__kind--${e.kind}`} />
                    <div>
                      <p>
                        <b>{e.who}</b> {e.text.startsWith(e.who) ? e.text.slice(e.who.length) : `· ${e.text}`}
                      </p>
                      <span className="small muted">{time(e.at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
