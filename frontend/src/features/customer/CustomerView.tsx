import { useState } from "react";
import { PersonAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { RoleIcon } from "../../components/RoleIcon";
import { T } from "../../components/T";
import { getLang, translate, useT } from "../../lib/i18n";
import { uid } from "../../lib/plan";
import { useTeam } from "../../lib/team";
import { logEntry } from "../../lib/store";
import type { CustomerMessage } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "../brain/markdown";
import "./customer.css";

const time = (at: number) =>
  new Date(at).toLocaleString(getLang() === "en" ? "en-GB" : "de-AT", { dateStyle: "short", timeStyle: "short" });

/** Mocked PM agent: compares the wish with the offer and drafts a reply. */
function pmDraft(msg: CustomerMessage, offerTitle?: string) {
  const against = offerTitle ?? translate("dem Angebot");
  return {
    impact: translate(
      "Prüft gegen {offer}. Wunsch vermutlich nicht enthalten, Aufwand und Kosten vor Versand schätzen.",
      { offer: against },
    ),
    draft: translate(
      "Guten Tag {name},\n\nvielen Dank für Ihre Nachricht. Wir haben Ihren Wunsch mit {offer} abgeglichen. Er ist dort nicht enthalten; wir melden uns mit einer Aufwandsschätzung und den Mehrkosten, bevor wir etwas umsetzen.\n\nViele Grüße\nIhr Ensemble-Team",
      { name: msg.from, offer: against },
    ),
  };
}

export function CustomerView({ project, update, me }: TabProps) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState<string[]>([]);
  const t = useT();
  const team = useTeam();
  const seedOf = (name: string) => team.find((m) => m.name === name)?.seed;
  // Colleagues who have this tab open right now (you are not listed).
  const watching = team.filter((m) => !m.me && m.online && m.tab === "customer");

  const offer = project.brain.find((d) => d.title.startsWith("Angebot"));
  const messages = [...project.customer].sort((a, b) => b.at - a.at);
  const pm = project.agents.find((a) => a.role === "pm");

  function setDraft(id: string, draft: string) {
    update((p) => ({ ...p, customer: p.customer.map((m) => (m.id === id ? { ...m, draft } : m)) }));
  }

  function send(msg: CustomerMessage) {
    if (!checked[msg.id]) return;
    update((p) => ({
      ...p,
      customer: p.customer.map((m) => (m.id === msg.id ? { ...m, sentAt: Date.now(), sentBy: me } : m)),
      log: [...p.log, logEntry(me, translate("hat Antwort an {name} gesendet (Umfang und Kosten geprüft)", { name: msg.from }), "kunde")],
    }));
  }

  function addMessage() {
    if (!from.trim() || !text.trim()) return;
    const msg: CustomerMessage = { id: uid(), from: from.trim(), at: Date.now(), text: text.trim() };
    update((p) => ({ ...p, customer: [...p.customer, msg] }));
    setFrom("");
    setText("");
    setThinking((ids) => [...ids, msg.id]);
    window.setTimeout(() => {
      const { impact, draft } = pmDraft(msg, offer?.title);
      update((p) => ({
        ...p,
        customer: p.customer.map((m) => (m.id === msg.id ? { ...m, impact, draft } : m)),
        log: [...p.log, logEntry(pm?.name ?? translate("PM-Agent"), translate("hat Antwortentwurf an {name} vorbereitet", { name: msg.from }), "agent")],
      }));
      setThinking((ids) => ids.filter((id) => id !== msg.id));
    }, 1500);
  }

  return (
    <div className="customer">
      <section className="customer__feed">
        <header className="customer__header">
          <div>
            <h2>{t("Kundenkommunikation")}</h2>
            <p className="small muted">
              {t("Der PM-Agent entwirft Antworten. Versendet wird erst, wenn ein Mensch Umfang und Kosten geprüft hat.")}
            </p>
          </div>
          {watching.length > 0 && (
            <span className="customer__watching small" title={watching.map((m) => t(m.activity ?? "", m.activityVars)).join("\n")}>
              {watching.map((m) => (
                <PersonAvatar key={m.id} name={m.name} seed={m.seed} size={22} />
              ))}
              {t("{names} liest mit", { names: watching.map((m) => m.name).join(", ") })}
            </span>
          )}
        </header>

        {messages.length === 0 && <p className="muted">{t("Noch keine Kundennachrichten.")}</p>}

        {messages.map((m) => (
          <article key={m.id} className="card customer__msg">
            <header className="customer__msg-head">
              <span className="customer__avatar">{m.from.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{m.from}</strong>
                <div className="small muted">{time(m.at)}</div>
              </div>
              {m.sentAt ? (
                <span className="customer__sent">
                  <span className="badge badge--ok">
                    <Icon name="check_circle" size={12} /> <T k="Gesendet" />
                  </span>
                  <span className="customer__by small muted" data-sent-by={m.sentBy}>
                    {m.sentBy && <PersonAvatar name={m.sentBy} seed={seedOf(m.sentBy)} size={18} />}
                    {m.sentBy
                      ? t("{time}, geprüft und gesendet von {name}", { time: time(m.sentAt), name: m.sentBy })
                      : time(m.sentAt)}
                  </span>
                </span>
              ) : m.draft ? (
                <span className="badge badge--warn">
                  <T k="Entwurf wartet auf Prüfung" />
                </span>
              ) : null}
            </header>
            <p className="customer__text">{m.text}</p>

            {thinking.includes(m.id) && (
              <div className="customer__thinking small">
                <RoleIcon role="pm" size={20} />
                {t("PM-Agent prüft gegen {offer} …", { offer: offer?.title ?? t("das Angebot") })}
              </div>
            )}

            {m.draft !== undefined && (
              <div className="customer__reply">
                {m.impact && (
                  <div className="customer__impact">
                    <Icon name="finance" size={16} />
                    <div>
                      <strong className="small">
                        {offer ? t("Impact-Check gegen {offer}", { offer: offer.title }) : t("Impact-Check")}
                      </strong>
                      <div>{m.impact}</div>
                    </div>
                  </div>
                )}

                <label className="field small">
                  <span className="row">
                    <RoleIcon role="pm" size={20} />
                    {t("Antwortentwurf des PM-Agenten")}
                  </span>
                  <textarea
                    className="customer__draft"
                    value={m.draft}
                    readOnly={!!m.sentAt}
                    onChange={(e) => setDraft(m.id, e.target.value)}
                  />
                </label>

                {!m.sentAt && (
                  <div className="customer__actions">
                    <label className="customer__check">
                      <input
                        type="checkbox"
                        checked={!!checked[m.id]}
                        onChange={(e) => setChecked((c) => ({ ...c, [m.id]: e.target.checked }))}
                      />
                      {t("Umfang und Kosten geprüft")}
                      <span className="customer__as small muted">
                        <PersonAvatar name={me} seed={seedOf(me)} size={18} />
                        {t("als {name}", { name: me })}
                      </span>
                    </label>
                    <button
                      className="btn btn--ok"
                      disabled={!checked[m.id] || !m.draft?.trim()}
                      title={checked[m.id] ? undefined : t("Erst Umfang und Kosten prüfen")}
                      onClick={() => send(m)}
                    >
                      <Icon name="attach_email" size={16} /> <T k="Senden" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}
      </section>

      <aside className="customer__side">
        <div className="card">
          <h3 className="customer__side-title">
            <Icon name="drafts" size={16} /> {t("Neue Kundennachricht erfassen")}
          </h3>
          <div className="customer__form">
            <label className="field small">
              {t("Von")}
              <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder={t("z. B. Frau Huber")} />
            </label>
            <label className="field small">
              {t("Nachricht")}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("E-Mail oder Nachricht hier einfügen …")}
              />
            </label>
            <button className="btn btn--primary" disabled={!from.trim() || !text.trim()} onClick={addMessage}>
              <T k="Erfassen und PM-Agent prüfen lassen" />
            </button>
          </div>
        </div>

        <div className="card">
          <h3 className="customer__side-title">
            <Icon name="business_center" size={16} /> {offer?.title ?? t("Angebot")}
          </h3>
          {offer ? (
            <div className="customer__offer">
              <Markdown source={offer.content} />
            </div>
          ) : (
            <p className="small muted">{t("Kein Angebot im Second Brain. Lade es unter „Second Brain“ hoch.")}</p>
          )}
        </div>
      </aside>
    </div>
  );
}
