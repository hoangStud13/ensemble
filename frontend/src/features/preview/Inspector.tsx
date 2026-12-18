import { useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import type { CommentInfo, PeerInfo, View } from "../../../../shared/protocol";
import { initials } from "../../components/Topbar";
import { inkOn } from "../../lib/color";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Glyph } from "./glyphs";
import { clock } from "./labels";
import { ReviewPanel } from "./ReviewPanel";

export type InspectorTab = "auswahl" | "abnahme" | "aktivitaet";

const TABS: { id: InspectorTab; label: string }[] = [
  { id: "auswahl", label: "Auswahl" },
  { id: "abnahme", label: "Abnahme" },
  { id: "aktivitaet", label: "Aktivität" },
];

export interface Selection {
  area: string;
  label: string;
  /** Second line, e.g. the file behind a node */
  sub: string | null;
  details: [string, string][];
}

export interface AiMessage {
  id: string;
  from: "me" | "ai";
  text: string;
}

interface Props extends TabProps {
  view: View;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  selection: Selection;
  here: PeerInfo[];
  agents: Agent[];
  comments: CommentInfo[];
  online: boolean;
  onComment: (text: string) => void;
  aiMessages: AiMessage[];
  onAsk: (text: string) => void;
  commentRef: RefObject<HTMLInputElement | null>;
  aiRef: RefObject<HTMLInputElement | null>;
}

function onEnter(send: () => void) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      send();
    }
  };
}

/** Right column: selection, comments and AI (design), plus Abnahme (F09) and activity. */
export function Inspector(props: Props) {
  const { tab, onTab, project, update, me } = props;
  return (
    <aside className="insp" aria-label="Auswahl, Kommentare und AI">
      <div className="insp__tabs" role="tablist">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`insp__tab ${tab === t.id ? "insp__tab--on" : ""}`}
            onClick={() => onTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "auswahl" && <SelectionPanel key={`${props.view}-${props.selection.area}`} {...props} />}
      {tab === "abnahme" && (
        <div className="insp__scroll">
          <ReviewPanel project={project} update={update} me={me} />
        </div>
      )}
      {tab === "aktivitaet" && <ActivityPanel {...props} />}
    </aside>
  );
}

function SelectionPanel(props: Props) {
  const { view, selection, here, agents, comments, online, onComment, aiMessages, onAsk, commentRef, aiRef } = props;
  const [comment, setComment] = useState("");
  const [wish, setWish] = useState("");
  const agentRole = view === "backend" ? "backend" : "frontend";

  const sendComment = () => {
    const text = comment.trim();
    if (!text || !online) return;
    onComment(text);
    setComment("");
  };

  const ask = () => {
    const text = wish.trim();
    if (!text) return;
    onAsk(text);
    setWish("");
  };

  return (
    <div className="insp__scroll">
      <section className="insp__sec">
        <p className="pv-label">{view === "backend" ? "Ausgewählter Node" : "Ausgewählt"}</p>
        <h2 className="insp__title">{selection.label}</h2>
        {selection.sub && <p className="insp__mono">{selection.sub}</p>}
        {selection.details.length > 0 && (
          <div className="insp__grid">
            {selection.details.map(([k, v]) => (
              <span key={k} className="insp__kv">
                <span>{k}</span>
                <span>{v}</span>
              </span>
            ))}
          </div>
        )}
        {(here.length > 0 || agents.length > 0) && (
          <div className="insp__chips">
            {here.map((p) => (
              <span key={p.id} className="insp__chip">
                <span className="pv-av pv-av--sm" style={{ background: p.color, color: inkOn(p.color) }}>
                  {initials(p.name)}
                </span>
                {p.name} bearbeitet
              </span>
            ))}
            {agents.map((a) => (
              <span key={a.id} className="insp__chip" style={{ "--role": ROLES[a.role].color } as CSSProperties}>
                <span className="pv-av pv-av--sm pv-av--lime">
                  <Glyph.Sparkle size={10} />
                </span>
                {a.name}
                {a.step && ` · ${a.step}`}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="insp__sec insp__sec--col">
        <h2 className="insp__h">
          Kommentare <span className="insp__muted">· {comments.length}</span>
        </h2>
        {comments.map((c) => (
          <div key={c.id} className="insp__comment">
            <span className="pv-av pv-av--md" style={{ background: c.color, color: inkOn(c.color) }}>
              {initials(c.authorName)}
            </span>
            <div>
              <b>{c.authorName}</b> <span className="insp__time">{clock(c.at)}</span>
              <p>{c.text}</p>
            </div>
          </div>
        ))}
        <div className="insp__row">
          <label htmlFor="pv-comment" className="sr-only">
            Kommentar schreiben
          </label>
          <input
            id="pv-comment"
            ref={commentRef}
            className="insp__input"
            maxLength={500}
            placeholder={online ? "Kommentar schreiben, alle sehen ihn sofort" : "Offline – keine Verbindung zum Live-Raum"}
            disabled={!online}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={onEnter(sendComment)}
          />
          <button type="button" className="insp__send" disabled={!online || !comment.trim()} onClick={sendComment}>
            Senden
          </button>
        </div>
      </section>

      <section className="insp__sec insp__sec--col insp__sec--grow">
        <h2 className="insp__h insp__h--ai">
          <span className="insp__ai-icon">
            <Glyph.Sparkle size={12} />
          </span>
          AI-Assistent
        </h2>
        <div className="insp__msg insp__msg--ai">
          Beschreib, was an „{selection.label}“ anders werden soll. Ich lege daraus ein Ticket für den{" "}
          {ROLES[agentRole].label}-Agenten an. Freigegeben wird es von einem Menschen.
        </div>
        {aiMessages.map((m) => (
          <div key={m.id} className={`insp__msg insp__msg--${m.from}`}>
            {m.text}
          </div>
        ))}
        <div className="insp__ctx">
          <span># {selection.label}</span>
          {comments.length > 0 && (
            <span>
              {comments.length} Kommentar{comments.length === 1 ? "" : "e"}
            </span>
          )}
          <span>{ROLES[agentRole].label}-Agent</span>
        </div>
        <div className="insp__row">
          <label htmlFor="pv-ai" className="sr-only">
            Nachricht an die AI
          </label>
          <input
            id="pv-ai"
            ref={aiRef}
            className="insp__input insp__input--ai"
            placeholder={view === "backend" ? "Was soll die AI an diesem Node ändern?" : "Was soll die AI mit der Auswahl tun?"}
            value={wish}
            onChange={(e) => setWish(e.target.value)}
            onKeyDown={onEnter(ask)}
          />
          <button type="button" className="insp__ask" disabled={!wish.trim()} onClick={ask}>
            An AI senden
          </button>
        </div>
      </section>
    </div>
  );
}

function ActivityPanel({ project }: Props) {
  const feed = [...project.log].sort((a, b) => b.at - a.at).slice(0, 20);
  return (
    <div className="insp__scroll">
      <section className="feed">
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
                  <span className="small muted">{clock(e.at)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
