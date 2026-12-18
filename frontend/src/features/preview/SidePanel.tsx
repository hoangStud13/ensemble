import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { useTeam } from "../../lib/team";
import type { Presence } from "../presence/usePresence";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Glyph } from "./glyphs";
import { PEOPLE, type AiMessage, type Comment, type PanelData } from "./mock";
import { Avatar } from "./PresenceMenu";

/** Asks the panel to unfold a section and put the cursor into its input. `n` changes on every request. */
export interface Reveal {
  target: "comment" | "ai";
  n: number;
}

interface Props {
  label: string;
  presence: Presence;
  comments: Comment[];
  onComment: (text: string) => void;
  view: "frontend" | "backend";
  /** Sections above the comments: selection, team */
  children: ReactNode;
  data: PanelData;
  reveal: Reveal | null;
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

function onEnter(send: () => void) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") send();
  };
}

/** Right column: selection, comments and AI assistant. Live comments supplement the demo thread. AI answers are simulated. */
export function SidePanel({ label, children, data, reveal, view, presence, comments, onComment }: Props) {
  const t = useT();
  const [me] = useTeam();
  const live = presence.comments.filter(c => c.view === view);
  const count = comments.length + live.length;
  const [messages, setMessages] = useState<AiMessage[]>(data.aiMessages);
  const [comment, setComment] = useState("");
  const [wish, setWish] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(true);
  const [aiOpen, setAiOpen] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const commentRef = useRef<HTMLInputElement>(null);
  const aiRef = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Toolbar buttons (Kommentar, AI fragen): unfold the section first, then focus its input.
  useLayoutEffect(() => {
    if (!reveal) return;
    setCollapsed(false);
    if (reveal.target === "comment") setCommentsOpen(true);
    else setAiOpen(true);
    const frame = requestAnimationFrame(() => (reveal.target === "comment" ? commentRef : aiRef).current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  const sendComment = () => {
    const text = comment.trim();
    if (!text) return;
    onComment(text);
    setComment("");
  };

  const ask = () => {
    const text = wish.trim();
    if (!text) return;
    const now = Date.now();
    setMessages((list) => [...list, { id: `${now}-me`, from: "me", text }]);
    setWish("");
    timer.current = window.setTimeout(() => {
      setMessages((list) => [...list, { id: `${now}-ai`, from: "ai", text: data.aiReply }]);
    }, 700);
  };

  if (collapsed) {
    return (
      <aside className="ws-side ws-side--rail" aria-label={t(label)}>
        <button type="button" className="ws-nav__toggle ws-flip" aria-label={t("Seitenleiste ausklappen")} onClick={() => setCollapsed(false)}>
          <Glyph.Panel collapsed />
        </button>
      </aside>
    );
  }

  return (
    <aside className="ws-side" aria-label={t(label)}>
      <div className="ws-side__top">
        <button type="button" className="ws-nav__toggle ws-flip" aria-label={t("Seitenleiste einklappen")} onClick={() => setCollapsed(true)}>
          <Glyph.Panel collapsed={false} />
        </button>
        <span>Details</span>
      </div>
      {children}

      <SideSection
        open={commentsOpen}
        onToggle={setCommentsOpen}
        title={
          <>
            <T k="Kommentare" /> <span className="ws-side__muted">· {count}</span>
          </>
        }
      >
        {comments.map((c) => (
          <div key={c.id} className="ws-comment">
            <Avatar p={c.who === "me" ? me : PEOPLE[c.who]} size={26} />
            <div>
              <b>{c.who === "me" ? me.name : PEOPLE[c.who].name}</b> <span className="ws-comment__time">{t(c.time)}</span>
              <p>{c.who === "me" ? c.text : t(c.text)}</p>
            </div>
          </div>
        ))}
        {live.map(c => (
          <div className="ws-comment" key={c.id}>
            <Avatar p={{name: c.authorName, color: c.color}} size={26} />
            <div><b>{c.authorName}</b> <span className="ws-comment__time">{new Date(c.at).toLocaleTimeString()}</span>
              <p>{c.text}</p>
            </div>
          </div>
        ))}
        <div className="ws-row">
          <label htmlFor="ws-comment-input" className="ws-sr">
            <T k="Kommentar schreiben" />
          </label>
          <input
            id="ws-comment-input" maxLength={500}
            ref={commentRef}
            className="ws-input"
            placeholder={t(data.commentPlaceholder)}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={onEnter(sendComment)}
          />
          <button type="button" className="ws-send" onClick={sendComment}>
            <T k="Senden" />
          </button>
        </div>
      </SideSection>

      <SideSection
        grow
        open={aiOpen}
        onToggle={setAiOpen}
        title={
          <>
            <span className="ws-ai-icon">
              <Glyph.Sparkle size={12} />
            </span>
            <T k="AI-Assistent" />
          </>
        }
      >
        {messages.map((m) => (
          <div key={m.id} className={`ws-msg ws-msg--${m.from}`}>
            {m.from === "ai" ? t(m.text) : m.text}
          </div>
        ))}
        <div className="ws-ctx">
          {data.context.map((c) => (
            <span key={c.label} className={c.mono ? "ws-mono" : undefined}>
              <T k={c.label} vars={{ n: count }} />
            </span>
          ))}
        </div>
        <div className="ws-row">
          <label htmlFor="ws-ai-input" className="ws-sr">
            <T k="Nachricht an die AI" />
          </label>
          <input
            id="ws-ai-input"
            ref={aiRef}
            className="ws-input ws-input--ai"
            placeholder={t(data.aiPlaceholder)}
            value={wish}
            onChange={(e) => setWish(e.target.value)}
            onKeyDown={onEnter(ask)}
          />
          <button type="button" className="ws-ask" onClick={ask}>
            <T k="An AI senden" />
          </button>
        </div>
      </SideSection>
    </aside>
  );
}
