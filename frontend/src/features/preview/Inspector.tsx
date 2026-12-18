import { useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import type { CommentInfo, PeerInfo, View } from "../../../../shared/protocol";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { RoleIcon } from "../../components/RoleIcon";
import type { IconName } from "../../components/icons";
import { initials } from "../../components/Topbar";
import { inkOn } from "../../lib/color";
import { useT } from "../../lib/i18n";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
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
  sub: string;
  icon: IconName;
  details: [string, string][];
}

interface Props extends TabProps {
  view: View;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  selection: Selection | null;
  here: PeerInfo[];
  agents: Agent[];
  comments: CommentInfo[];
  online: boolean;
  onComment: (text: string) => void;
  /** Creates a ticket for the agent of this view and returns its key. */
  onAsk: (text: string) => string;
  commentRef: RefObject<HTMLTextAreaElement | null>;
  aiRef: RefObject<HTMLTextAreaElement | null>;
}

/** Enter sends, Shift+Enter makes a new line. */
function submitOnEnter(send: () => void) {
  return (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
}

export function Inspector(props: Props) {
  const { tab, onTab, project, update, me } = props;
  const t = useT();
  return (
    <aside className="insp">
      <div className="insp__tabs" role="tablist">
        {TABS.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={tab === x.id}
            className={`insp__tab ${tab === x.id ? "insp__tab--on" : ""}`}
            onClick={() => onTab(x.id)}
          >
            <T k={x.label} />
          </button>
        ))}
      </div>
      <div className="insp__body">
        {tab === "auswahl" && <SelectionPanel key={props.selection?.area ?? "none"} {...props} />}
        {tab === "abnahme" && <ReviewPanel project={project} update={update} me={me} />}
        {tab === "aktivitaet" && <ActivityPanel {...props} />}
      </div>
    </aside>
  );
}

function SelectionPanel({ view, selection, here, agents, comments, online, onComment, onAsk, commentRef, aiRef }: Props) {
  const [comment, setComment] = useState("");
  const [wish, setWish] = useState("");
  const [created, setCreated] = useState("");
  const t = useT();

  if (!selection) {
    return (
      <p className="insp__empty small muted">
        {t("Element in der Vorschau anklicken, um es zu kommentieren oder an die AI zu schicken.")}
      </p>
    );
  }

  const agentRole = view === "backend" ? "backend" : "frontend";
  const roleLabel = t(ROLES[agentRole].label);

  const sendComment = () => {
    const text = comment.trim();
    if (!text || !online) return;
    onComment(text);
    setComment("");
  };

  const ask = () => {
    const text = wish.trim();
    if (!text) return;
    setCreated(onAsk(text));
    setWish("");
  };

  return (
    <div className="insp__stack">
      <section className="insp__sel">
        <span className="insp__sel-icon">
          <Icon name={selection.icon} size={18} />
        </span>
        <div>
          <h3>{selection.label}</h3>
          <p className="small muted">{selection.sub}</p>
        </div>
      </section>

      <section className="insp__block">
        <p className="insp__label">
          <T k="Gerade hier" />
        </p>
        {here.length === 0 && agents.length === 0 ? (
          <p className="small muted">{t("Niemand außer dir.")}</p>
        ) : (
          <div className="insp__chips">
            {here.map((p) => (
              <span key={p.id} className="insp__chip">
                <span className="insp__chip-av" style={{ background: p.color, color: inkOn(p.color) }}>
                  {initials(p.name)}
                </span>
                {p.name}
              </span>
            ))}
            {agents.map((a) => (
              <span key={a.id} className="insp__chip" style={{ "--role": ROLES[a.role].color } as CSSProperties}>
                <RoleIcon role={a.role} size={18} />
                {a.name}
                {a.step && <span className="muted">{a.step}</span>}
              </span>
            ))}
          </div>
        )}
      </section>

      {selection.details.length > 0 && (
        <section className="insp__block">
          <p className="insp__label">
            <T k="Details" />
          </p>
          <dl className="insp__dl">
            {selection.details.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="insp__block">
        <p className="insp__label">
          <Icon name="comment_bank" size={14} /> <T k="Kommentare" />
          {comments.length > 0 && <span className="insp__count">{comments.length}</span>}
        </p>
        {comments.length > 0 && (
          <ul className="insp__comments">
            {comments.map((c) => (
              <li key={c.id}>
                <span className="insp__chip-av" style={{ background: c.color, color: inkOn(c.color) }}>
                  {initials(c.authorName)}
                </span>
                <div>
                  <p className="insp__meta">
                    <b>{c.authorName}</b> <span className="muted">{clock(c.at)}</span>
                  </p>
                  <p className="insp__text">{c.text}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={commentRef}
          className="insp__input"
          rows={2}
          maxLength={500}
          placeholder={online ? t("Kommentar schreiben…") : t("Offline: Kommentare brauchen den Live-Raum")}
          disabled={!online}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          onKeyDown={submitOnEnter(sendComment)}
        />
        <div className="insp__actions">
          <span className="small muted">
            <T k="Für alle im Raum sichtbar" />
          </span>
          <button className="btn btn--sm" disabled={!online || !comment.trim()} onClick={sendComment}>
            <T k="Kommentieren" />
          </button>
        </div>
      </section>

      <section className="insp__block insp__ai">
        <p className="insp__label">
          <Icon name="auto_awesome_motion" size={14} /> <T k="AI-Assistent" />
        </p>
        <textarea
          ref={aiRef}
          className="insp__input"
          rows={3}
          placeholder={t("Was soll der {role}-Agent an „{label}“ ändern?", { role: roleLabel, label: selection.label })}
          value={wish}
          onChange={(e) => {
            setWish(e.target.value);
            setCreated("");
          }}
          onKeyDown={submitOnEnter(ask)}
        />
        {created && (
          <p className="insp__done small">
            <Icon name="check_circle" size={14} />
            {t("Ticket {key} für den {role}-Agenten im Backlog. Freigabe danach durch einen Menschen.", {
              key: created,
              role: roleLabel,
            })}
          </p>
        )}
        <div className="insp__actions">
          <span className="small muted">
            <T k="Wird als Ticket angelegt" />
          </span>
          <button className="btn btn--sm btn--primary" disabled={!wish.trim()} onClick={ask}>
            <T k="An AI senden" />
          </button>
        </div>
      </section>
    </div>
  );
}

function ActivityPanel({ project }: Props) {
  const t = useT();
  const feed = [...project.log].sort((a, b) => b.at - a.at).slice(0, 20);
  return (
    <section className="feed">
      {feed.length === 0 ? (
        <p className="small muted">{t("Noch keine Einträge.")}</p>
      ) : (
        <ul>
          {feed.map((e) => (
            <li key={e.id}>
              <span className={`feed__kind feed__kind--${e.kind}`} />
              <div>
                <p>
                  <b>{e.who}</b> {e.text.startsWith(e.who) ? e.text.slice(e.who.length) : e.text}
                </p>
                <span className="small muted">{clock(e.at)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
