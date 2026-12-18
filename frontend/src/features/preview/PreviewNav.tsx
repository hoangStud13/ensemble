import { useState, type ReactNode } from "react";
import { Glyph } from "./glyphs";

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

interface Props {
  collapsed: boolean;
  onCollapse: (v: boolean) => void;
  /** Files of the built site */
  files: string[];
  /** The page shown in the frame; only this one is highlighted */
  page: string;
  onOpen: (page: string) => void;
}

/** Left column of the frontend view: the pages and files the agents built. */
export function PreviewNav({ collapsed, onCollapse, files, page, onOpen }: Props) {
  if (collapsed) {
    return (
      <aside className="ws-nav ws-nav--rail" aria-label="Seiten und Dateien">
        <button type="button" className="ws-nav__toggle" aria-label="Navigation ausklappen" onClick={() => onCollapse(false)}>
          <Glyph.Panel collapsed />
        </button>
      </aside>
    );
  }

  const pages = files.filter((f) => f.endsWith(".html"));
  const others = files.filter((f) => !f.endsWith(".html"));

  return (
    <aside className="ws-nav" aria-label="Seiten und Dateien">
      <div className="ws-nav__top">
        <span>Navigation</span>
        <button type="button" className="ws-nav__toggle" aria-label="Navigation einklappen" onClick={() => onCollapse(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
      </div>

      <Section title="Seiten">
        {pages.length === 0 && <p className="ws-nav__empty">Noch keine Seite gebaut.</p>}
        {pages.map((f) => (
          <button
            type="button"
            key={f}
            className={`ws-nav__page ${f === page ? "ws-nav__page--on" : ""}`}
            aria-current={f === page ? "page" : undefined}
            onClick={() => onOpen(f)}
          >
            {f}
          </button>
        ))}
      </Section>

      {others.length > 0 && (
        <Section title="Dateien">
          {others.map((f) => (
            <div key={f} className="ws-nav__layer ws-nav__layer--child">
              {f}
            </div>
          ))}
        </Section>
      )}
    </aside>
  );
}
