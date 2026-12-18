import { useState, type ReactNode } from "react";
import { Glyph } from "./glyphs";
import { LAYERS, MY_LAYER, PAGES, PEOPLE } from "./mock";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <h2 className="ws-nav__h">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className={`ws-caret ${open ? "" : "ws-caret--closed"}`}>
            <Glyph.Caret open={false} />
          </span>
          {title}
        </button>
      </h2>
      {open && children}
    </section>
  );
}

/** Left column of the frontend view: pages and layers, with who is where. */
export function PreviewNav({ collapsed, onCollapse }: { collapsed: boolean; onCollapse: (v: boolean) => void }) {
  if (collapsed) {
    return (
      <aside className="ws-nav ws-nav--rail" aria-label="Seiten und Ebenen">
        <button type="button" className="ws-nav__toggle" aria-label="Navigation ausklappen" onClick={() => onCollapse(false)}>
          <Glyph.Panel collapsed />
        </button>
      </aside>
    );
  }

  return (
    <aside className="ws-nav" aria-label="Seiten und Ebenen">
      <div className="ws-nav__top">
        <span>Navigation</span>
        <button type="button" className="ws-nav__toggle" aria-label="Navigation einklappen" onClick={() => onCollapse(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
      </div>

      <Section title="Seiten">
        {PAGES.map((page) => (
          <div key={page.id} className={`ws-nav__page ${page.active ? "ws-nav__page--on" : ""}`}>
            {page.name}
            <span className="ws-nav__dots">
              {page.people.map((id) => (
                <span key={id} className="ws-nav__dot" style={{ background: PEOPLE[id].color }} title={PEOPLE[id].name} />
              ))}
            </span>
          </div>
        ))}
      </Section>

      <Section title="Ebenen">
        {LAYERS.map((layer) => {
          // Only the layer I am on is highlighted, in my colour. Other people are not shown here.
          const mine = layer.id === MY_LAYER;
          return (
            <div
              key={layer.id}
              className={`ws-nav__layer ${layer.child ? "ws-nav__layer--child" : ""} ${mine ? "ws-nav__layer--on" : ""}`}
              style={mine ? { background: `${PEOPLE.me.color}24` } : undefined}
              aria-current={mine ? "true" : undefined}
            >
              {layer.kind} {layer.name}
            </div>
          );
        })}
      </Section>
    </aside>
  );
}
