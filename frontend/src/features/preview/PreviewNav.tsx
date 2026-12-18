import { useState, type CSSProperties, type ReactNode } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import type { Agent } from "../../lib/types";
import { ELEMENT_LABEL, type ElementId } from "./BookingDemo";
import { Glyph } from "./glyphs";

interface Props {
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  selected: ElementId | null;
  onSelect: (id: ElementId) => void;
  /** Everyone else in the frontend view */
  pagePeople: PeerInfo[];
  people: Partial<Record<ElementId, PeerInfo[]>>;
  badges: Partial<Record<ElementId, Agent[]>>;
  commentCount: Partial<Record<ElementId, number>>;
}

/** Layer tree of the reservation page: groups (#) and their elements. */
type Layer = { group: string } | { id: ElementId; glyph: string; depth: 0 | 1 };

const LAYERS: Layer[] = [
  { id: "header", glyph: "#", depth: 0 },
  { group: "Formular" },
  { id: "date", glyph: "▢", depth: 1 },
  { id: "time", glyph: "▢", depth: 1 },
  { id: "guests", glyph: "▢", depth: 1 },
  { id: "name", glyph: "▢", depth: 1 },
  { group: "Buchung" },
  { id: "hint", glyph: "T", depth: 1 },
  { id: "submit", glyph: "▢", depth: 1 },
];

const LAYER_COUNT = LAYERS.length;

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <h2 className="pnav__h">
        <button type="button" className="pnav__head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Glyph.Caret open={open} />
          {title}
          <span className="pnav__count">{count}</span>
        </button>
      </h2>
      {open && children}
    </section>
  );
}

/** Left navigation of the frontend view: pages and layers, both collapsible, and the whole panel too. */
export function PreviewNav(props: Props) {
  const { collapsed, onCollapse, selected, onSelect, pagePeople, people, badges, commentCount } = props;

  if (collapsed) {
    return (
      <aside className="pnav pnav--rail" aria-label="Seiten und Ebenen">
        <button type="button" className="pnav__toggle" aria-label="Navigation ausklappen" onClick={() => onCollapse(false)}>
          <Glyph.Panel collapsed />
        </button>
        <button type="button" className="pnav__toggle pnav__toggle--on" title="Seite: Reservieren" onClick={() => onCollapse(false)}>
          <Glyph.Page />
        </button>
        {pagePeople.map((p) => (
          <span key={p.id} className="pnav__dot" style={{ background: p.color }} title={p.name} />
        ))}
      </aside>
    );
  }

  return (
    <aside className="pnav" aria-label="Seiten und Ebenen">
      <div className="pnav__top">
        <span>Navigation</span>
        <button type="button" className="pnav__toggle" aria-label="Navigation einklappen" onClick={() => onCollapse(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
      </div>

      <Section title="Seiten" count={1}>
        <div className="pnav__page pnav__page--on">
          Reservieren
          <span className="pnav__dots">
            {pagePeople.map((p) => (
              <span key={p.id} className="pnav__dot" style={{ background: p.color }} title={p.name} />
            ))}
          </span>
        </div>
      </Section>

      <Section title="Ebenen" count={LAYER_COUNT}>
        {LAYERS.map((l) => {
          if ("group" in l) {
            return (
              <div key={l.group} className="pnav__layer">
                # {l.group}
              </div>
            );
          }
          const lead = people[l.id]?.[0];
          const extra = (people[l.id]?.length ?? 0) - 1;
          const agents = badges[l.id] ?? [];
          const comments = commentCount[l.id] ?? 0;
          return (
            <button
              type="button"
              key={l.id}
              className={`pnav__layer pnav__layer--btn ${l.depth ? "pnav__layer--child" : ""} ${
                selected === l.id ? "pnav__layer--on" : ""
              } ${lead ? "pnav__layer--peer" : ""}`}
              style={lead ? ({ "--peer": lead.color } as CSSProperties) : undefined}
              onClick={() => onSelect(l.id)}
            >
              <span className="pnav__name">
                {l.glyph} {ELEMENT_LABEL[l.id]}
              </span>
              {comments > 0 && <span className="pnav__comments">{comments}</span>}
              {agents.length > 0 && <span className="pnav__ai">AI</span>}
              {lead && (
                <span className="pnav__who">
                  {lead.name}
                  {extra > 0 && ` +${extra}`}
                </span>
              )}
            </button>
          );
        })}
      </Section>
    </aside>
  );
}
