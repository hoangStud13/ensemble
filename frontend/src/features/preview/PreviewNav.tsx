import { useState, type ReactNode } from "react";
import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { Glyph } from "./glyphs";
import type { OutlineItem } from "./inspect";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <h2 className="ws-nav__h">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className={`ws-caret ${open ? "" : "ws-caret--closed"}`}>
            <Glyph.Caret open={false} />
          </span>
          <T k={title} />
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
  /** Sections of the page in the frame, reported by the page itself */
  outline: OutlineItem[];
  /** Section of the picked element */
  selectedId: number | null;
  onFocus: (id: number) => void;
}

/** Left column of the frontend view: the pages the agents built, the sections of the open page, the other files. */
export function PreviewNav({ collapsed, onCollapse, files, page, onOpen, outline, selectedId, onFocus }: Props) {
  const t = useT();
  if (collapsed) {
    return (
      <aside className="ws-nav ws-nav--rail" aria-label={t("Seiten und Dateien")}>
        <button type="button" className="ws-nav__toggle" aria-label={t("Navigation ausklappen")} onClick={() => onCollapse(false)}>
          <Glyph.Panel collapsed />
        </button>
      </aside>
    );
  }

  const pages = files.filter((f) => f.endsWith(".html"));
  const others = files.filter((f) => !f.endsWith(".html"));

  return (
    <aside className="ws-nav" aria-label={t("Seiten und Dateien")}>
      <div className="ws-nav__top">
        <span>{t("Navigation")}</span>
        <button type="button" className="ws-nav__toggle" aria-label={t("Navigation einklappen")} onClick={() => onCollapse(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
      </div>

      <Section title="Seiten">
        {pages.length === 0 && <p className="ws-nav__empty">{t("Noch keine Seite gebaut.")}</p>}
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

      {pages.length > 0 && (
        <Section title="Ebenen">
          {outline.length === 0 && <p className="ws-nav__empty">{t("Keine Abschnitte erkannt.")}</p>}
          {outline.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`ws-nav__layer ws-nav__layer--pick ${item.id === selectedId ? "ws-nav__layer--picked" : ""}`}
              style={{ paddingLeft: 28 + item.depth * 14 }}
              aria-pressed={item.id === selectedId}
              title={`${item.label} (<${item.tag}>)`}
              onClick={() => onFocus(item.id)}
            >
              <span>{item.label}</span>
            </button>
          ))}
        </Section>
      )}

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
