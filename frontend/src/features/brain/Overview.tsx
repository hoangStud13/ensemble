import { AgentAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useLang, useT } from "../../lib/i18n";
import type { Project } from "../../lib/types";
import { customerData, euro, total } from "../customer/model";
import { Markdown, type LinkHandler } from "./markdown";
import { NOTE_TYPES, resolve, type ParsedDoc } from "./ontology";
import { PageIcon, SourceMark } from "./PageIcon";

interface Props {
  project: Project;
  docs: ParsedDoc[];
  onOpen: (id: string) => void;
  onLink: LinkHandler;
}

/** Read the same pages and evidence as the graph. Inferred rules never count as decisions. */
export function Overview({ project, docs, onOpen, onLink }: Props) {
  const t = useT();
  const lang = useLang();
  // First valid answer wins on the server; a refused answer (409) shows up in actionError.
  const { answerDecision, busy, actionError } = useBuild();
  const confirmed = docs.filter(d => d.doc.decision).reverse();
  const rules = docs.filter(d => d.type === "regel" && !d.generated);
  const requirements = docs.filter(d => d.type === "anforderung" && !d.generated);
  const offers = docs.filter(d => d.type === "angebot" && !d.generated);
  const inferred = docs.filter(d => d.derived && ["regel", "anforderung", "angebot"].includes(d.type));
  const questions = project.questions.filter(q => !q.answer);
  const { decisions, offers: quotes } = customerData(project);
  const messages = decisions.filter(d => d.request && !d.request.sentAt);
  const pending = questions.length + messages.length + inferred.length;

  function evidence(page: ParsedDoc) {
    const source = page.doc.source;
    return (
      <button key={page.doc.id} className="brief__source" onClick={() => onOpen(page.doc.id)}>
        {source ? <SourceMark source={source} /> : <PageIcon page={page} size={16} />}
        {source && <>{source} · </>}
        {page.doc.title}
      </button>
    );
  }

  function fact(page: ParsedDoc) {
    const { doc, relations } = page;
    const refs = relations.filter(r => ["quelle", "source", "betrifft"].includes(r.rel))
      .map(r => resolve(docs, r)).filter((p): p is ParsedDoc => !!p);
    const applies = relations.find(r => r.rel === "gilt_für");
    const deadline = page.props.find(([key]) => key === "frist")?.[1];
    // The server titles a decision document "Beschluss: <question>" (cut at 120 characters).
    const answer = doc.decision && project.questions.find(q => q.answer && doc.title === `Beschluss: ${q.text}`.slice(0, 120));
    return (
      <article className="brief__entry" key={doc.id}>
        <h3>{doc.decision ? t("Bestätigte Entscheidung") : doc.title}</h3>
        {applies && <p className="brief__meta">{t("Gilt für")} {applies.target}</p>}
        {deadline && <p className="brief__meta">{t("Frist")} · {deadline}</p>}
        {answer && answer.answer ? <>
          <p>{answer.text}</p>
          <strong>{answer.answer.option}</strong>
          <p className="brief__meta">{answer.answer.by} · {new Date(answer.answer.at).toLocaleString(lang === "de" ? "de-AT" : "en-GB")}</p>
        </> : <Markdown source={page.body.replace(/^# [^\n]*\n?/, "")} onLink={onLink} />}
        <div className="brief__refs">
          {evidence(page)}
          {refs.map(evidence)}
        </div>
      </article>
    );
  }

  return (
    <div className="brief">
      <section>
        <h2><Icon name="check_circle" size={21} />{t("Was gerade gilt")}</h2>
        {confirmed.map(fact)}
        {rules.map(fact)}
        {!confirmed.length && !rules.length && <p className="muted">{t("Noch keine dokumentierten Regeln oder bestätigten Entscheidungen.")}</p>}
        {requirements.length > 0 && <h2>{t("Anforderungen")}</h2>}
        {requirements.map(fact)}
        {offers.length > 0 && <h2>{t("Angebote")}</h2>}
        {offers.map(fact)}
      </section>
      <section>
        <h2><Icon name="add_alert" size={21} />{t("Was noch offen ist")} <span>{pending}</span></h2>
        {actionError && <p className="form-error" role="alert">{actionError}</p>}
        {!pending && <p className="muted">{t("Keine offenen Fragen oder Prüfungen.")}</p>}
        {questions.map(q => {
          const agent = project.agents.find(a => a.id === q.agentId);
          const ticket = project.tickets.find(x => x.id === q.ticketId);
          return <article className="brief__entry" key={q.id}>
            <div className="brief__meta">
              {agent && <AgentAvatar agent={agent} size={26} />}
              {agent?.name} · {t("Rückfrage")}
              {ticket && <button className="brief__source" onClick={() => onOpen("ticket-" + ticket.id)}>{ticket.key}</button>}
            </div>
            <h3>{q.text}</h3>
            <details>
              <summary><T k="Antwort auswählen" /></summary>
              {q.options.map(option => <button key={option} className="btn btn--sm" disabled={busy}
                onClick={() => void answerDecision(q.id, option)}>{option}</button>)}
            </details>
          </article>;
        })}
        {messages.map(item => {
          const m = item.request!;
          const extra = quotes.find(q => q.id === item.extra);
          const amount = extra && total(extra);
          const base = quotes.find(q => q.id === item.offerId);
          const quote = base && docs.find(d => d.type === "angebot" &&
            (d.doc.id === base.id || d.doc.title === base.name));
          return <article className="brief__entry" key={m.id}>
            <div className="brief__meta"><Icon name="attach_email" size={18} />{m.from} · {t(m.review ? "Versand offen" : "Antwort offen")}</div>
            <h3>{m.text}</h3>
            {item.impact && <p>{item.impact}</p>}
            {amount != null && item.offerId && <p><strong>{t("Zusatzangebot")} · +{t("{amount} netto", { amount: euro(amount) })}</strong></p>}
            <div className="brief__refs">
              <button className="brief__source" onClick={() => onOpen("mail-" + m.id)}><T k="Originalnachricht" /></button>
              {quote && evidence(quote)}
              <a className="brief__source" href={`#/p/${project.id}/customer`}><T k="Zum Kunden" /> →</a>
            </div>
          </article>;
        })}
        {inferred.map(page => <article className="brief__entry" key={page.doc.id}>
          <div className="brief__meta">{t(NOTE_TYPES[page.type].label)} · {t("Automatisch erkannt, ungeprüft")}</div>
          <h3>{page.doc.title}</h3>
          <div className="brief__refs">
            <button className="brief__source" onClick={() => onOpen(page.doc.id)}><T k="Dokument" /></button>
            {page.relations.filter(r => r.rel === "quelle").map(r => {
              const source = resolve(docs, r);
              return source && evidence(source);
            })}
          </div>
        </article>)}
      </section>
    </div>
  );
}
