import { useState } from "react";
import { Icon } from "../../components/Icon";
import { ROLES } from "../../lib/roles";
import { uid } from "../../lib/plan";
import { logEntry } from "../../lib/store";
import type { CustomerMessage } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { Markdown } from "../brain/markdown";
import "./customer.css";

const time = (at: number) => new Date(at).toLocaleString("de-AT", { dateStyle: "short", timeStyle: "short" });

/** Mocked PM agent: compares the wish with the offer and drafts a reply. */
function pmDraft(msg: CustomerMessage, offerTitle?: string) {
  const against = offerTitle ?? "dem Angebot";
  return {
    impact: `Prüft gegen ${against} · Wunsch vermutlich nicht enthalten · Aufwand und Kosten vor Versand schätzen`,
    draft: `Guten Tag ${msg.from},\n\nvielen Dank für Ihre Nachricht. Wir haben Ihren Wunsch mit ${against} abgeglichen. Er ist dort nicht enthalten; wir melden uns mit einer Aufwandsschätzung und den Mehrkosten, bevor wir etwas umsetzen.\n\nViele Grüße\nIhr Ensemble-Team`,
  };
}

export function CustomerView({ project, update, me }: TabProps) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState<string[]>([]);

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
      customer: p.customer.map((m) => (m.id === msg.id ? { ...m, sentAt: Date.now() } : m)),
      log: [...p.log, logEntry(me, `hat Antwort an ${msg.from} gesendet (Umfang und Kosten geprüft)`, "kunde")],
    }));
  }

  function addMessage() {
    if (!from.trim() || !text.trim()) return;
    const msg: CustomerMessage = { id: uid(), from: from.trim(), at: Date.now(), text: text.trim() };
    update((p) => ({ ...p, customer: [...p.customer, msg] }));
    setFrom("");
    setText("");
    setThinking((t) => [...t, msg.id]);
    window.setTimeout(() => {
      const { impact, draft } = pmDraft(msg, offer?.title);
      update((p) => ({
        ...p,
        customer: p.customer.map((m) => (m.id === msg.id ? { ...m, impact, draft } : m)),
        log: [...p.log, logEntry(pm?.name ?? "PM-Agent", `hat Antwortentwurf an ${msg.from} vorbereitet`, "agent")],
      }));
      setThinking((t) => t.filter((id) => id !== msg.id));
    }, 1500);
  }

  return (
    <div className="customer">
      <section className="customer__feed">
        <header className="customer__header">
          <div>
            <h2>Kundenkommunikation</h2>
            <p className="small muted">Der PM-Agent entwirft Antworten. Versendet wird erst, wenn ein Mensch Umfang und Kosten geprüft hat.</p>
          </div>
        </header>

        {messages.length === 0 && <p className="muted">Noch keine Kundennachrichten.</p>}

        {messages.map((m) => (
          <article key={m.id} className="card customer__msg">
            <header className="customer__msg-head">
              <span className="customer__avatar">{m.from.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{m.from}</strong>
                <div className="small muted">{time(m.at)}</div>
              </div>
              {m.sentAt ? (
                <span className="badge badge--ok">
                  <Icon name="check_circle" size={12} /> Gesendet {time(m.sentAt)}
                </span>
              ) : m.draft ? (
                <span className="badge badge--warn">Entwurf wartet auf Prüfung</span>
              ) : null}
            </header>
            <p className="customer__text">{m.text}</p>

            {thinking.includes(m.id) && (
              <div className="customer__thinking small">
                <span className="role-dot" style={{ background: ROLES.pm.color }}>
                  <Icon name={ROLES.pm.icon} size={13} />
                </span>
                PM-Agent prüft gegen {offer?.title ?? "das Angebot"} …
              </div>
            )}

            {m.draft !== undefined && (
              <div className="customer__reply">
                {m.impact && (
                  <div className="customer__impact">
                    <Icon name="finance" size={16} />
                    <div>
                      <strong className="small">Impact-Check{offer ? ` · gegen ${offer.title}` : ""}</strong>
                      <div>{m.impact}</div>
                    </div>
                  </div>
                )}

                <label className="field small">
                  <span className="row">
                    <span className="role-dot" style={{ background: ROLES.pm.color }}>
                      <Icon name={ROLES.pm.icon} size={13} />
                    </span>
                    Antwortentwurf des PM-Agenten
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
                      Umfang und Kosten geprüft
                    </label>
                    <button
                      className="btn btn--ok"
                      disabled={!checked[m.id] || !m.draft?.trim()}
                      title={checked[m.id] ? undefined : "Erst Umfang und Kosten prüfen"}
                      onClick={() => send(m)}
                    >
                      <Icon name="attach_email" size={16} /> Senden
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
            <Icon name="drafts" size={16} /> Neue Kundennachricht erfassen
          </h3>
          <div className="customer__form">
            <label className="field small">
              Von
              <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="z. B. Frau Huber" />
            </label>
            <label className="field small">
              Nachricht
              <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="E-Mail oder Nachricht hier einfügen …" />
            </label>
            <button className="btn btn--primary" disabled={!from.trim() || !text.trim()} onClick={addMessage}>
              Erfassen und PM-Agent prüfen lassen
            </button>
          </div>
        </div>

        <div className="card">
          <h3 className="customer__side-title">
            <Icon name="business_center" size={16} /> {offer?.title ?? "Angebot"}
          </h3>
          {offer ? (
            <div className="customer__offer">
              <Markdown source={offer.content} />
            </div>
          ) : (
            <p className="small muted">Kein Angebot im Second Brain. Lade es unter „Second Brain“ hoch.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
