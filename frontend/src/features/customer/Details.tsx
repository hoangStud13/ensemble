import { useRef, useState } from "react";
import type { Channel, ConversationEntry, Offer } from "../../demo/customer";
import type { CustomerMessage } from "../../lib/types";
import { useBuild } from "../../lib/build";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "../brain/markdown";
import { Avatar } from "./CustomerProfile";
import { Glyph } from "./Glyph";
import { dateLabel, euro, stamp, total, type CustomerDecision } from "./model";
import slack from "./slack.svg";
import outlook from "./outlook.svg";
import teams from "./teams.svg";

const logos: Record<Channel, string> = { Slack: slack, Outlook: outlook, Teams: teams };

export function Sources({messages}: {messages: ConversationEntry[]}) {
  const sources = [...new Set(messages.flatMap((m) => m.platform ? [m.platform] : []))];
  if (!sources.length) return <Glyph name="chat" />;
  return <span className="logos">{sources.map((name) => <img key={name} src={logos[name]} alt={name} />)}</span>;
}

export function Tag({kind, children}: {kind: "okay" | "waiting" | "estimate"; children: string}) {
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
    const ok = await logApproval(`Umfang und Kosten geprüft · Antwortentwurf für ${request.from} · ${request.text}`);
    setSaving(false);
    if (ok) {
      setReview({by: me, at: Date.now()});
    } else {
      setCost(false);
      setFeedback("Die Freigabe konnte nicht protokolliert werden. Bitte erneut versuchen.");
    }
  }

  async function copy() {
    if (!request.review || !request.draft || request.sentAt) return;
    try {
      await navigator.clipboard.writeText(request.draft);
      setFeedback("Entwurf kopiert.");
    } catch {
      // The Clipboard API may be unavailable on the local network over HTTP.
      if (!draft.current) return;
      const selection = window.getSelection();
      selection?.selectAllChildren(draft.current);
      setFeedback("Bitte den markierten Entwurf über das Kontextmenü kopieren.");
    }
  }

  return <div className="draft">
    <div className="bar">
      <span className="draft-heading"><Glyph name="spark" />{request.sentAt ? "Gesendete Antwort" : "Antwortentwurf des PM-Agenten"}</span>
      {request.sentAt ? <small>{stamp(request.sentAt)}</small> :
        <Tag kind={request.review ? "okay" : "waiting"}>{request.review ? "Geprüft" : "Prüfung offen"}</Tag>}
    </div>
    <p ref={draft}>{request.draft}</p>
    {!request.sentAt && <>
      <div className="checklist" role="group" aria-label="Persönliche Prüfung vor dem Versand">
        <label><input type="checkbox" checked={scope} disabled={saving} onChange={(e) => void check(e.target.checked,cost)} />Umfang geprüft</label>
        <label><input type="checkbox" checked={cost} disabled={saving} onChange={(e) => void check(scope,e.target.checked)} />Kosten geprüft</label>
        <button className="outline" disabled={!request.review} onClick={copy}><Glyph name="copy" />Entwurf kopieren</button>
      </div>
      <small className="caption">{request.review
        ? `Geprüft von ${request.review.by} am ${stamp(request.review.at)}. Versand im ursprünglichen Kanal.`
        : "Nach deiner Prüfung kannst du den Entwurf kopieren und im ursprünglichen Kanal versenden."}</small>
      <small className="note" role="status">{feedback}</small>
    </>}
  </div>;
}

export function DecisionDetail({item,offers,openOffer,me,update}: Reviewer & {
  item: CustomerDecision; offers: Offer[]; openOffer: (id:string) => void;
}) {
  const base = offers.find((q) => q.id === item.offerId);
  const extra = offers.find((q) => q.id === item.extra);
  const budget = base && total(base);
  const increment = extra && total(extra);
  return <>
    <div className="heading">
      <h2>{item.title}</h2><Tag kind={item.closed ? "okay" : "waiting"}>{item.closed ? "Beschlossen" : "Offen"}</Tag>
    </div>
    <p className="explain">{item.summary}</p>
    {item.impact && <div className="comparison">
      <div className="comparison-heading"><Glyph name="spark" />Angebotsvergleich des PM-Agenten</div>
      <p>{item.impact}
        {budget != null && increment != null && <> Die Mehrkosten von {euro(increment)} erhöhen die Gesamtsumme von {euro(budget)} auf <strong>{euro(budget+increment)} netto</strong>.</>}
      </p>
      <div className="related">
        {base && <button onClick={() => openOffer(base.id)}><Glyph name="file" />{base.lines ? base.name : base.title}</button>}
        {extra && <button onClick={() => openOffer(extra.id)}><Glyph name="file" />{extra.name} · Entwurf</button>}
      </div>
    </div>}
    <div className="feedtitle"><h3>Zugehörige Nachrichten</h3><span className="total">{item.messages.length}</span></div>
    <ol className="stream">
      {item.messages.map((m,i) => <li className="post" key={i}>
        <Avatar name={m.from} />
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
  const related = decisions.filter((d) => d.offerId === offer.id || d.extra === offer.id);
  return <>
    <div className="heading"><h2>{offer.title}</h2>
      {offer.accepted !== undefined && <Tag kind={offer.accepted ? "okay" : "estimate"}>{offer.accepted ? "Angenommen" : "Entwurf"}</Tag>}
    </div>
    <div className="mut">{offer.name}{offer.date && ` · ${dateLabel(offer.date)} ${offer.date.slice(0,4)}`}</div>
    {offer.lines ? <>
      <div className="bill">
        {offer.lines.map((l) => <div key={l.label} className="charge"><span>{l.label}</span><b>{l.days} PT</b><b>{euro(l.amount)}</b></div>)}
        <div className="charge"><span>Gesamt netto</span><b>{offer.lines.reduce((sum,l) => sum+l.days,0)} PT</b><b>{euro(total(offer)!)}</b></div>
      </div>
      <p className="explain">{offer.description}</p>
    </> : <Markdown source={offer.description} />}
    {related.length > 0 && <div className="feedtitle"><h3>Zugehörige Entscheidungen</h3></div>}
    {related.map((d) => <button key={d.id} className="jump" onClick={() => openDecision(d.id)}>
      <Glyph name="chat" />{d.title}{d.extra && d.extra !== offer.id && " · Zusatzwunsch"}<Glyph name="right" />
    </button>)}
  </>;
}
