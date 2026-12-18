import { useRef, useState } from "react";
import type { TabProps } from "../../pages/WorkspacePage";
import type { Offer } from "../../demo/customer";
import { CustomerProfile } from "./CustomerProfile";
import { DecisionDetail, OfferDetail, Sources, Tag } from "./Details";
import { Glyph } from "./Glyph";
import { customerData, dateLabel, euro, total, type CustomerDecision } from "./model";
import "./customer.css";

type Page = { kind: "decision" | "offer"; id: string };

function DecisionRow({ item, timeline, extra, open }: {
  item: CustomerDecision; timeline: boolean; extra?: Offer; open: () => void;
}) {
  const count = item.messages.length;
  const amount = extra && total(extra);
  const review = item.request?.review;
  const status = <Tag kind={item.closed ? "okay" : "waiting"}>{item.closed ? "Beschlossen" : "Offen"}</Tag>;
  const title = <span className="label">{item.title}</span>;
  return (
    <button className={timeline ? "moment" : "item"} onClick={open}>
      {timeline && <>
        <time className="when" dateTime={item.date}>
          <b>{dateLabel(item.date)}</b><small>{item.date.slice(0,4)}</small>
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
            {count} {count === 1 ? "Nachricht" : "Nachrichten"}
            {!timeline && <time dateTime={item.date}>{dateLabel(item.date)}</time>}
          </span>
          {item.draft && !item.request?.sentAt && <span className="reviewline">
            <Glyph name={review ? "check" : "spark"} />
            {review ? "Entwurf geprüft" : "Entwurf prüfen"}{amount != null && ` · +${euro(amount)} netto`}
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
                {offer.accepted ? "Angenommen" : "Entwurf"}
              </Tag>}
            </span>
          </span>
        </span>
        <span className="price">{amount != null && <>{euro(amount)} <small>netto</small></>}</span>
        <span className="go"><Glyph name="right" /></span>
      </span>
    </button>
  );
}

function CustomerPage({project, update, me}: TabProps) {
  const [timeline, setTimeline] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { decisions, offers } = customerData(project);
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
      <p className="localnote">Kundennachrichten und Antwortentwürfe liegen vorerst nur auf diesem Gerät. Geprüfte Entwürfe stehen für alle im Protokoll.</p>
      <div className="split">
        <CustomerProfile project={project} update={update} />
        <div className="customer-panels" ref={panel} tabIndex={-1}>
          {decision || offer ? (
            <section className="surface detail">
              <button className="back" onClick={() => navigate(null)}>
                <Glyph name="back" />{timeline ? "Zum Zeitstrahl" : "Zur Übersicht"}
              </button>
              {decision && <DecisionDetail key={decision.id} item={decision} offers={offers}
                openOffer={openOffer} update={update} me={me} />}
              {offer && <OfferDetail offer={offer} decisions={decisions} openDecision={openDecision} />}
            </section>
          ) : <>
            <section className="surface block">
              <div className="sectiontitle">
                <h2>Entscheidungen</h2><span className="total">{decisions.length}</span>
                {list.length > 0 && <button className="outline viewtoggle" onClick={() => setTimeline(!timeline)}>
                  <Glyph name={timeline ? "list" : "timeline"} />{timeline ? "Liste" : "Zeitstrahl"}
                </button>}
              </div>
              {!list.length ? <p className="empty">Noch keine Entscheidungen. Beantwortete Rückfragen vom Board erscheinen hier.</p>
                : timeline ? <ol className="chronology" aria-label="Entscheidungen in zeitlicher Reihenfolge">{list}</ol> : list}
            </section>
            <section className="surface block">
              <div className="sectiontitle"><h2>Angebote</h2><span className="total">{offers.length}</span></div>
              {offers.map((q) => <OfferRow key={q.id} offer={q} open={() => openOffer(q.id)} />)}
              {!offers.length && <p className="empty">Noch kein Angebot. Lade ein Angebot im Second Brain hoch.</p>}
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
