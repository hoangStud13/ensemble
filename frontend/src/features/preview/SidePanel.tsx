import { useState, type ReactNode } from "react";
import { Glyph } from "./glyphs";

/** Asks the panel to unfold a section and put the cursor into its input. `n` changes on every request. */
export interface Reveal {
  target: "comment" | "ai";
  n: number;
}

interface SectionProps {
  title: ReactNode;
  children: ReactNode;
  grow?: boolean;
  /** Controlled from outside; without it the section keeps its own state */
  open?: boolean;
  onToggle?: (open: boolean) => void;
}

/** One foldable section of the right column, with the same caret as the navigation on the left. */
export function SideSection({ title, children, grow, open, onToggle }: SectionProps) {
  const [own, setOwn] = useState(true);
  const isOpen = open ?? own;
  const toggle = () => (onToggle ? onToggle(!isOpen) : setOwn(!isOpen));
  return (
    <section className={`ws-side__sec ws-side__sec--col ${grow && isOpen ? "ws-side__sec--grow" : ""}`}>
      <h2 className="ws-side__fold">
        <button type="button" aria-expanded={isOpen} onClick={toggle}>
          <span className={`ws-caret ${isOpen ? "" : "ws-caret--closed"}`}>
            <Glyph.Caret open={false} />
          </span>
          {title}
        </button>
      </h2>
      {isOpen && children}
    </section>
  );
}
