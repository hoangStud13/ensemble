import { useState, type CSSProperties, type ReactNode } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import { ELEMENT_ORDER, type ElementId } from "./BookingDemo";
import { elementLabel } from "./labels";

interface Props {
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  selected: ElementId | null;
  onSelect: (id: ElementId) => void;
  people: Partial<Record<ElementId, PeerInfo[]>>;
  badges: Partial<Record<ElementId, Agent[]>>;
  commentCount: Partial<Record<ElementId, number>>;
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg className={`chevron ${open ? "chevron--open" : ""}`} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="pnav__section">
      <button className="pnav__head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Caret open={open} />
        <span>{title}</span>
        <span className="pnav__count">{count}</span>
      </button>
      {open && children}
    </section>
  );
}

/** Left navigation of the frontend view: pages and the layers of the open page, both collapsible. */
export function PreviewNav({ collapsed, onCollapse, selected, onSelect, people, badges, commentCount }: Props) {
  const t = useT();
  if (collapsed) {
    return (
      <nav className="pnav pnav--rail" aria-label={t("Navigation")}>
        <button className="pnav__icon" onClick={() => onCollapse(false)} title={t("Navigation ausklappen")}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <button className="pnav__icon pnav__icon--on" onClick={() => onCollapse(false)} title={t("Seite: {name}", { name: "Reservieren" })}>
          <Icon name="drafts" size={18} />
        </button>
        {ELEMENT_ORDER.filter((id) => people[id]?.length).map((id) => (
          <button
            key={id}
            className="pnav__icon"
            onClick={() => onSelect(id)}
            title={`${elementLabel(id)}: ${people[id]!.map((p) => p.name).join(", ")}`}
          >
            <span className="pnav__dot" style={{ background: people[id]![0]!.color }} />
          </button>
        ))}
      </nav>
    );
  }

  return (
    <nav className="pnav" aria-label={t("Navigation")}>
      <div className="pnav__top">
        <span>
          <T k="Navigation" />
        </span>
        <button className="pnav__icon" onClick={() => onCollapse(true)} title={t("Navigation einklappen")}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <Section title={t("Seiten")} count={1}>
        <ul className="pnav__list">
          <li>
            <button className="pnav__item pnav__item--on">
              <Icon name="drafts" size={16} />
              <span className="pnav__name">
                Reservieren
                <span className="small muted">/reservieren</span>
              </span>
            </button>
          </li>
        </ul>
      </Section>

      <Section title={t("Ebenen")} count={ELEMENT_ORDER.length}>
        <ul className="pnav__list">
          {ELEMENT_ORDER.map((id) => {
            const here = people[id] ?? [];
            const agents = badges[id] ?? [];
            const comments = commentCount[id] ?? 0;
            return (
              <li key={id}>
                <button
                  className={`pnav__item pnav__item--layer ${selected === id ? "pnav__item--on" : ""}`}
                  onClick={() => onSelect(id)}
                >
                  <span className="pnav__frame" />
                  <span className="pnav__name">{elementLabel(id)}</span>
                  <span className="pnav__marks">
                    {comments > 0 && <span className="pnav__comments">{comments}</span>}
                    {agents.map((a) => (
                      <span
                        key={a.id}
                        className="pnav__agent"
                        style={{ "--role": ROLES[a.role].color } as CSSProperties}
                        title={`${a.name}: ${a.step ?? ""}`}
                      />
                    ))}
                    {here.map((p) => (
                      <span key={p.id} className="pnav__dot" style={{ background: p.color }} title={p.name} />
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>
    </nav>
  );
}
