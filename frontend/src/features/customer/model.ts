import { bistro, type Decision, type Offer } from "../../demo/customer";
import originalOffer from "../../demo/bistro-wien/angebot.md?raw";
import { getLang, translate, type Lang } from "../../lib/i18n";
import type { CustomerMessage, Project } from "../../lib/types";

export interface CustomerDecision extends Decision {
  request?: CustomerMessage;
  offerId?: string;
}

const locale = (lang: Lang) => (lang === "en" ? "en-GB" : "de-AT");
export const euro = (value: number, lang = getLang()) => value.toLocaleString(lang === "en" ? "en-GB" : "de-DE") + " €";
export const total = (offer: Offer) => offer.lines?.reduce((sum, item) => sum + item.amount, 0);
export const stamp = (at: number, lang = getLang()) => new Date(at).toLocaleString(locale(lang), {dateStyle:"short", timeStyle:"short"});
export const dateLabel = (iso: string, lang = getLang()) => new Date(iso).toLocaleDateString(lang === "en" ? "en-GB" : "de-DE", {
  day: "numeric", month: "short", timeZone: "UTC",
});

/** Mocked PM agent: compares a new customer wish with the offer and drafts a reply for a human to check. */
export function pmDraft(message: CustomerMessage, offerTitle?: string) {
  const offer = offerTitle ?? translate("dem Angebot");
  return {
    impact: translate("Bitte mit {offer} abgleichen und mögliche Mehrkosten vor dem Versand prüfen.", {offer}),
    draft: translate("Hallo {name}, danke für deine Nachricht. Wir prüfen, ob der Wunsch im Angebot enthalten ist, und stimmen mögliche Mehrkosten vor der Umsetzung mit dir ab.", {name: message.from}),
  };
}

export function customerData(project: Project) {
  const demo = project.id === "bistro-wien" ? bistro : undefined;
  const docs = project.brain.filter((doc) => /^Angebot\b/i.test(doc.title));
  const normalize = (text: string) => text.trim().replace(/\r\n/g, "\n");
  const baseline = demo && docs.find((doc) => normalize(doc.content) === normalize(originalOffer));
  const offers: Offer[] = [
    ...(demo?.offers.filter((offer) => offer.id !== "base" || baseline) ?? []),
    ...docs.filter((doc) => doc !== baseline).map((doc) => ({
      id: doc.id, title: doc.title, name: "Second Brain", description: doc.content,
    })),
  ];

  const decisions: CustomerDecision[] = [];
  const remaining = new Set(project.customer);
  for (const item of demo?.decisions ?? []) {
    // Older demo projects used random message IDs. Retain their draft and send history.
    const request = item.draft ? project.customer.find((m) =>
      m.id === item.id || m.text === item.messages[0].text
    ) : undefined;
    if (request) remaining.delete(request);
    decisions.push({
      ...item, request,
      closed: item.closed || !!request?.sentAt,
      draft: request?.draft ?? item.draft,
      offerId: baseline ? "base" : undefined,
      impact: baseline ? item.impact : translate("Das ursprüngliche Angebot fehlt oder wurde geändert. Bitte den Umfang erneut prüfen."),
    });
  }

  for (const message of remaining) {
    decisions.push({
      id: message.id, title: message.text, summary: translate("Nachricht von {name}", {name: message.from}),
      closed: !!message.sentAt, date: new Date(message.at).toISOString(),
      messages: [{from: message.from, text: message.text, when: stamp(message.at)}],
      impact: message.impact, draft: message.draft, request: message,
      offerId: baseline ? "base" : docs[0]?.id,
    });
  }
  for (const question of project.questions) {
    const answer = question.answer;
    if (!answer) continue;
    decisions.push({
      id: question.id, title: question.text, summary: answer.option, closed: true,
      date: new Date(answer.at).toISOString(),
      messages: [{from: answer.by, when: stamp(answer.at), source: "Board", text: answer.option}],
    });
  }
  decisions.sort((a,b) => b.date.localeCompare(a.date));
  return { demo, decisions, offers };
}
