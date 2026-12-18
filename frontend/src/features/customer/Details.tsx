import { useRef, useState, type ReactNode } from "react";
import type { Channel, ConversationEntry, Offer } from "../../demo/customer";
import type { CustomerMessage } from "../../lib/types";
import { useBuild } from "../../lib/build";
import { PersonAvatar } from "../../components/AgentAvatar";
import { T } from "../../components/T";
import { useLang, useT } from "../../lib/i18n";
import { useTeam } from "../../lib/team";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "../brain/markdown";
import { Avatar } from "./CustomerProfile";
import { Glyph } from "./Glyph";
import { dateLabel, euro, stamp, total, type CustomerDecision } from "./model";
import slack from "./slack.svg";
import outlook from "./outlook.svg";
import teams from "./teams.svg";

const logos: Record<Channel, string> = { Slack: slack, Outlook: outlook, Teams: teams };

/** Like <T>, for texts formatted per language (dates, amounts): both stacked, so controls keep their size. */
export function Dual({de, en}: {de: string; en: string}) {
  const lang = useLang();
  return <span className="t-stable">
    <span data-on={lang === "de" || undefined} aria-hidden={lang !== "de" || undefined}>{de}</span>
    <span data-on={lang === "en" || undefined} aria-hidden={lang !== "en" || undefined}>{en}</span>
  </span>;
}

/** A team member gets their pixel avatar, everybody else (customer side) initials. */
export function Face({name, size}: {name: string; size: number}) {
  const person = useTeam().find((m) => m.name === name);
  return person ? <PersonAvatar name={name} seed={person.seed} size={size} /> : <Avatar name={name} />;
}

export function Sources({messages}: {messages: ConversationEntry[]}) {
  const sources = [...new Set(messages.flatMap((m) => m.platform ? [m.platform] : []))];
  if (!sources.length) return <Glyph name="chat" />;
  return <span className="logos">{sources.map((name) => <img key={name} src={logos[name]} alt={name} />)}</span>;
}

export function Tag({kind, children}: {kind: "okay" | "waiting" | "estimate"; children: ReactNode}) {
  return <span className={`tag ${kind}`}>
    <Glyph name={kind === "okay" ? "check" : kind === "estimate" ? "file" : "clock"} />{children}
  </span>;
}

type Reviewer = Pick<TabProps, "me" | "update">;

function Draft({request, update, me}: Reviewer & {request: CustomerMessage}) {
  const [scope,setScope] = useState(!!request.review);
  const [cost,setCost] = useState(!!request.review);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const draft = useRef<HTMLParagraphElement>(null);
  const { logApproval } = useBuild();
  const t = useT();

  async function check(nextScope: boolean, nextCost: boolean) {
    setScope(nextScope);
    setCost(nextCost);
    setFeedback("");
    const checked = nextScope && nextCost;
    if (checked === !!request.review) return;
    const setReview = (review: CustomerMessage["review"]) =>
      update((p) => ({...p, customer: p.customer.map((m) => m.id === request.id ? {...m, review} : m)}));
    if (!checked) {
      setReview(undefined);
      return;
    }
    // The sign-off is a release (who, what, when): it goes on record on the server for everyone first,
    // and only counts here once the server took it.
    setSaving(true);
    const ok = await logApproval(`Umfang und Kosten geprüft · ${t("Antwortentwurf für {name}", {name: request.from})} · ${request.text}`);
    setSaving(false);
    if (ok) {
      setReview({by: me, at: Date.now()});
    } else {
      setCost(false);
      setFeedback(t("Die Freigabe konnte nicht protokolliert werden. Bitte erneut versuchen."));
    }
  }

  async function send() {
    if (!request.review || !request.draft || request.sentAt) return;
    // F10: sending is a release by a human; it goes on record on the server (who, what, when) first.
    setSaving(true);
    const ok = await logApproval(`Antwort an ${request.from} als gesendet markiert · ${request.text}`);
    setSaving(false);
    if (!ok) {
      setFeedback(t("Die Freigabe konnte nicht protokolliert werden. Bitte erneut versuchen."));
      return;
    }
    update((p) => ({
      ...p,
      customer: p.customer.map((m) => m.id === request.id && m.review && !m.sentAt ? {...m, sentAt: Date.now(), sentBy: me} : m),
    }));
  }

  async function copy() {
    if (!request.review || !request.draft || request.sentAt) return;
    try {
      await navigator.clipboard.writeText(request.draft);
      setFeedback(t("Entwurf kopiert."));
    } catch {
      // The Clipboard API may be unavailable on the local network over HTTP.
      if (!draft.current) return;
      const selection = window.getSelection();
      selection?.selectAllChildren(draft.current);
      setFeedback(t("Bitte den markierten Entwurf über das Kontextmenü kopieren."));
    }
  }

  return <div className="draft">
    <div className="bar">
      <span className="draft-heading"><Glyph name="spark" /><T k={request.sentAt ? "Gesendete Antwort" : "Antwortentwurf des PM-Agenten"} /></span>
      {request.sentAt ? <Tag kind="okay"><T k="Gesendet" /></Tag> :
        <Tag kind={request.review ? "okay" : "waiting"}><T k={request.review ? "Geprüft" : "Prüfung offen"} /></Tag>}
    </div>
    <p ref={draft}>{request.draft}</p>
    {request.sentAt ? <>
      {request.review && <small className="caption byline">
        <Face name={request.review.by} size={20} />
        {t("Geprüft von {name} am {time}.", {name: request.review.by, time: stamp(request.review.at)})}
      </small>}
      <small className="caption byline">
        {request.sentBy && <Face name={request.sentBy} size={20} />}
        {request.sentBy ? t("Gesendet von {name} am {time}.", {name: request.sentBy, time: stamp(request.sentAt)})
          : t("Gesendet am {time}.", {time: stamp(request.sentAt)})}
      </small>
    </> : <>
      <div className="checklist" role="group" aria-label={t("Persönliche Prüfung vor dem Versand")}>
        <label><input type="checkbox" checked={scope} disabled={saving} onChange={(e) => void check(e.target.checked,cost)} /><T k="Umfang geprüft" /></label>
        <label><input type="checkbox" checked={cost} disabled={saving} onChange={(e) => void check(scope,e.target.checked)} /><T k="Kosten geprüft" /></label>
        <span className="draft-actions">
          <button className="outline copy" disabled={!request.review} onClick={copy}><Glyph name="copy" /><T k="Entwurf kopieren" /></button>
          <button className="solid" disabled={!request.review || saving} onClick={() => void send()}><Glyph name="check" /><T k="Als gesendet markieren" /></button>
        </span>
      </div>
      <small className="caption byline">{request.review ? <>
        <Face name={request.review.by} size={20} />
        {t("Geprüft von {name} am {time}. Versand im ursprünglichen Kanal.", {name: request.review.by, time: stamp(request.review.at)})}
      </> : t("Nach deiner Prüfung kannst du den Entwurf kopieren und im ursprünglichen Kanal versenden.")}</small>
      <small className="note" role="status">{feedback}</small>
    </>}
  </div>;
}

export function DecisionDetail({item,offers,openOffer,me,update}: Reviewer & {
  item: CustomerDecision; offers: Offer[]; openOffer: (id:string) => void;
}) {
  const t = useT();
  const base = offers.find((q) => q.id === item.offerId);
  const extra = offers.find((q) => q.id === item.extra);
  const budget = base && total(base);
  const increment = extra && total(extra);
  return <>
    <div className="heading">
      <h2>{item.title}</h2><Tag kind={item.closed ? "okay" : "waiting"}><T k={item.closed ? "Beschlossen" : "Offen"} /></Tag>
    </div>
    <p className="explain">{item.summary}</p>
    {item.impact && <div className="comparison">
      <div className="comparison-heading"><Glyph name="spark" />{t("Angebotsvergleich des PM-Agenten")}</div>
      <p>{item.impact}
        {budget != null && increment != null && <> {t("Die Mehrkosten von {extra} erhöhen die Gesamtsumme von {base} auf", {extra: euro(increment), base: euro(budget)})} <strong>{t("{amount} netto", {amount: euro(budget+increment)})}</strong>.</>}
      </p>
      <div className="related">
        {base && <button onClick={() => openOffer(base.id)}><Glyph name="file" />{base.lines ? base.name : base.title}</button>}
        {extra && <button onClick={() => openOffer(extra.id)}><Glyph name="file" />{extra.name} · <T k="Entwurf" /></button>}
      </div>
    </div>}
    <div className="feedtitle"><h3>{t("Zugehörige Nachrichten")}</h3><span className="total">{item.messages.length}</span></div>
    <ol className="stream">
      {item.messages.map((m,i) => <li className="post" key={i}>
        <Face name={m.from} size={33} />
        <div>
          <div className="author"><b>{m.from}</b><time>{m.when}</time></div>
          <div className="source">
            {m.platform && <><img src={logos[m.platform]} alt="" /><b>{m.platform}</b><span className="dot">·</span></>}
            <span className="where">{m.source}</span>
          </div>
          <p>{m.text}</p>
        </div>
      </li>)}
    </ol>
    {item.request?.draft && <Draft request={item.request} me={me} update={update} />}
  </>;
}

export function OfferDetail({offer, decisions, openDecision}: {
  offer: Offer; decisions: CustomerDecision[]; openDecision: (id:string) => void;
}) {
  const t = useT();
  const related = decisions.filter((d) => d.offerId === offer.id || d.extra === offer.id);
  return <>
    <div className="heading"><h2>{offer.title}</h2>
      {offer.accepted !== undefined && <Tag kind={offer.accepted ? "okay" : "estimate"}><T k={offer.accepted ? "Angenommen" : "Entwurf"} /></Tag>}
    </div>
    <div className="mut">{offer.name}{offer.date && ` · ${dateLabel(offer.date)} ${offer.date.slice(0,4)}`}</div>
    {offer.lines ? <>
      <div className="bill">
        {offer.lines.map((l) => <div key={l.label} className="charge"><span>{l.label}</span><b>{t("{days} PT", {days: l.days})}</b><b>{euro(l.amount)}</b></div>)}
        <div className="charge"><span>{t("Gesamt netto")}</span><b>{t("{days} PT", {days: offer.lines.reduce((sum,l) => sum+l.days,0)})}</b><b>{euro(total(offer)!)}</b></div>
      </div>
      <p className="explain">{offer.description}</p>
    </> : <Markdown source={offer.description} />}
    {related.length > 0 && <div className="feedtitle"><h3>{t("Zugehörige Entscheidungen")}</h3></div>}
    {related.map((d) => <button key={d.id} className="jump" onClick={() => openDecision(d.id)}>
      <Glyph name="chat" />{d.title}{d.extra && d.extra !== offer.id && <> · <T k="Zusatzwunsch" /></>}<Glyph name="right" />
    </button>)}
  </>;
}
