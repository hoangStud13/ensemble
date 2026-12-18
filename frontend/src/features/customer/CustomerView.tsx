import { useEffect, useRef, useState, type FormEvent } from "react";
import type { TabProps } from "../../pages/WorkspacePage";
import type { Offer } from "../../demo/customer";
import { T } from "../../components/T";
import { translate, useT } from "../../lib/i18n";
import { uid } from "../../lib/plan";
import { logEntry } from "../../lib/store";
import type { CustomerMessage } from "../../lib/types";
import { CustomerProfile } from "./CustomerProfile";
import { DecisionDetail, Dual, Face, OfferDetail, Sources, Tag } from "./Details";
import { Glyph } from "./Glyph";
import { customerData, dateLabel, euro, pmDraft, total, type CustomerDecision } from "./model";
import "./customer.css";

type Page = { kind: "decision" | "offer"; id: string };

function DecisionRow({ item, timeline, extra, open }: {
  item: CustomerDecision; timeline: boolean; extra?: Offer; open: () => void;
}) {
  const count = item.messages.length;
  const amount = extra && total(extra);
  const review = item.request?.review;
  const status = <Tag kind={item.closed ? "okay" : "waiting"}><T k={item.closed ? "Beschlossen" : "Offen"} /></Tag>;
  const date = <Dual de={dateLabel(item.date, "de")} en={dateLabel(item.date, "en")} />;
  const title = <span className="label">{item.title}</span>;
  return (
    <button className={timeline ? "moment" : "item"} onClick={open}>
      {timeline && <>
        <time className="when" dateTime={item.date}>
          <b>{date}</b><small>{item.date.slice(0,4)}</small>
        </time>
        <span className="axis" aria-hidden="true">
          <span className={item.closed ? "point" : "point wait"}><Glyph name={item.closed ? "check" : "clock"} /></span>
        </span>
      </>}
      <span className={timeline ? "eventbody" : "itemrow"}>
        <span className="decision">
          {timeline ? <span className="eventheading">{title}{status}</span> : title}
          {timeline && <span className="outcome">{item.summary}</span>}
          <span className="meta">
            <Sources messages={item.messages} />
            <T k={count === 1 ? "{count} Nachricht" : "{count} Nachrichten"} vars={{count}} />
            {!timeline && <time dateTime={item.date}>{date}</time>}
          </span>
          {item.draft && !item.request?.sentAt && <span className="reviewline">
            {review ? <Face name={review.by} size={18} /> : <Glyph name="spark" />}
            <T k={review ? "Entwurf geprüft" : "Entwurf prüfen"} />
            {amount != null && <Dual de={` · +${euro(amount, "de")} netto`} en={` · +${euro(amount, "en")} net`} />}
          </span>}
          {item.request && !item.draft && <span className="reviewline thinking">
            <Glyph name="spark" /><T k="PM-Agent prüft gegen das Angebot …" />
          </span>}
        </span>
        {!timeline && <>{status}<span className="go"><Glyph name="right" /></span></>}
      </span>
      {timeline && <span className="go"><Glyph name="right" /></span>}
    </button>
  );
}

function OfferRow({ offer, open }: { offer: Offer; open: () => void }) {
  const amount = total(offer);
  return (
    <button className="item" onClick={open}>
      <span className="itemrow">
        <span className="quote">
          <span className="papericon"><Glyph name="file" /></span>
          <span>
            <span className="label">{offer.title}</span>
            <span className="meta">{offer.name}
              {offer.accepted !== undefined && <Tag kind={offer.accepted ? "okay" : "estimate"}>
                <T k={offer.accepted ? "Angenommen" : "Entwurf"} />
              </Tag>}
            </span>
          </span>
        </span>
        <span className="price">{amount != null && <><Dual de={euro(amount, "de")} en={euro(amount, "en")} /> <small><T k="netto" /></small></>}</span>
        <span className="go"><Glyph name="right" /></span>
      </span>
    </button>
  );
}

/** Records a customer message from another channel; the PM agent then checks it against the offer. */
function MessageForm({ save, close }: { save: (message: CustomerMessage) => void; close: () => void }) {
  const t = useT();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    if (!field("from") || !field("text")) return;
    save({ id: uid(), from: field("from"), text: field("text"), at: Date.now() });
  }
  return (
    <form className="contactform messageform" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <label>{t("Von")}<input name="from" autoFocus required pattern=".*\S.*" maxLength={72} placeholder={t("z. B. Anna Huber")} /></label>
      <label>{t("Nachricht")}<textarea name="text" required rows={3} maxLength={1000} placeholder={t("E-Mail oder Nachricht hier einfügen …")} /></label>
      <div className="actions">
        <button type="button" onClick={close}><T k="Abbrechen" /></button>
        <button className="solid" type="submit"><T k="Erfassen und PM-Agent prüfen lassen" /></button>
      </div>
    </form>
  );
}

function CustomerPage({project, update, me}: TabProps) {
  const [timeline, setTimeline] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const [adding, setAdding] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const t = useT();
  const { decisions, offers } = customerData(project);

  // Mocked PM agent: every new message without a draft gets an impact check and a reply draft.
  const unchecked = project.customer.filter((m) => !m.draft && !m.sentAt).map((m) => m.id).join();
  useEffect(() => {
    if (!unchecked) return;
    const timer = window.setTimeout(() => update((p) => {
      const pm = p.agents.find((a) => a.role === "pm");
      const offer = p.brain.find((d) => /^Angebot\b/i.test(d.title))?.title;
      const fresh = p.customer.filter((m) => !m.draft && !m.sentAt);
      return {
        ...p,
        customer: p.customer.map((m) => fresh.includes(m) ? {...m, ...pmDraft(m, offer)} : m),
        log: [...p.log, ...fresh.map((m) => logEntry(pm?.name ?? translate("PM-Agent"),
          translate("hat Antwortentwurf an {name} vorbereitet", {name: m.from}), "agent"))],
      };
    }), 1500);
    return () => window.clearTimeout(timer);
  }, [unchecked, update]);

  function addMessage(message: CustomerMessage) {
    update((p) => ({
      ...p,
      customer: [...p.customer, message],
      log: [...p.log, logEntry(me, translate("hat eine Nachricht von {name} erfasst", {name: message.from}), "kunde")],
    }));
    setAdding(false);
  }
  const decision = page?.kind === "decision" && decisions.find((d) => d.id === page.id);
  const offer = page?.kind === "offer" && offers.find((q) => q.id === page.id);

  function navigate(next: Page | null) {
    setPage(next);
    requestAnimationFrame(() => {
      const node = panel.current;
      if (!node) return;
      node.focus({preventScroll:true});
      const top = node.closest(".workspace")?.getBoundingClientRect().top ?? 0;
      if (node.getBoundingClientRect().top < top) node.scrollIntoView({block:"start"});
    });
  }
  const openDecision = (id: string) => navigate({kind:"decision", id});
  const openOffer = (id: string) => navigate({kind:"offer", id});
  const list = (timeline ? [...decisions].reverse() : decisions).map((d) => {
    const row = <DecisionRow key={d.id} item={d} timeline={timeline}
      extra={offers.find((q) => q.id === d.extra)} open={() => openDecision(d.id)} />;
    return timeline ? <li key={d.id}>{row}</li> : row;
  });

  return (
    <div className="customer">
      <div className="split">
        <CustomerProfile project={project} update={update} />
        <div className="customer-panels" ref={panel} tabIndex={-1}>
          {decision || offer ? (
            <section className="surface detail">
              <button className="back" onClick={() => navigate(null)}>
                <Glyph name="back" /><T k={timeline ? "Zum Zeitstrahl" : "Zur Übersicht"} />
              </button>
              {decision && <DecisionDetail key={decision.id} item={decision} offers={offers}
                openOffer={openOffer} update={update} me={me} />}
              {offer && <OfferDetail offer={offer} decisions={decisions} openDecision={openDecision} />}
            </section>
          ) : <>
            <section className="surface block">
              <div className="sectiontitle">
                <h2><T k="Entscheidungen" /></h2><span className="total">{decisions.length}</span>
                <span className="sectionactions">
                  <button className="outline viewtoggle" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                    <Glyph name={adding ? "x" : "plus"} /><T k="Nachricht erfassen" />
                  </button>
                  {list.length > 0 && <button className="outline viewtoggle" onClick={() => setTimeline(!timeline)}>
                    <Glyph name={timeline ? "list" : "timeline"} /><T k={timeline ? "Liste" : "Zeitstrahl"} />
                  </button>}
                </span>
              </div>
              {adding && <MessageForm save={addMessage} close={() => setAdding(false)} />}
              {!list.length ? <p className="empty">{t("Noch keine Entscheidungen. Beantwortete Rückfragen vom Board erscheinen hier.")}</p>
                : timeline ? <ol className="chronology" aria-label={t("Entscheidungen in zeitlicher Reihenfolge")}>{list}</ol> : list}
            </section>
            <section className="surface block">
              <div className="sectiontitle"><h2><T k="Angebote" /></h2><span className="total">{offers.length}</span></div>
              {offers.map((q) => <OfferRow key={q.id} offer={q} open={() => openOffer(q.id)} />)}
              {!offers.length && <p className="empty">{t("Noch kein Angebot. Lade ein Angebot im Second Brain hoch.")}</p>}
            </section>
          </>}
        </div>
      </div>
    </div>
  );
}

export function CustomerView(props: TabProps) {
  return <CustomerPage key={props.project.id} {...props} />;
}
