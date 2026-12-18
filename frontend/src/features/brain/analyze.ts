// Turns plain project input (client, description, notes, uploads, tickets) into the same typed notes the
// curated demo has: client organisation and people, the project, rules, requirements, decisions, offers,
// meetings and tickets, connected by relations. Everything here is derived on the fly and never written
// back into the sources. Titles are taken from the input, so they are the same in both UI languages.
import type { Lang } from "../../lib/i18n";
import { translateTo } from "../../lib/i18n";
import { ROLES } from "../../lib/roles";
import type { Ticket } from "../../lib/types";
import type { NoteType, ParsedDoc } from "./ontology";

const HONORIFIC = "(?:Frau|Herrn?|Fr\\.|Hr\\.|Dr\\.|Mag\\.|Prof\\.|Ms\\.?|Mrs\\.?|Mr\\.?)";
const NAME = "\\p{Lu}[\\p{L}'-]+(?:\\s\\p{Lu}[\\p{L}'-]+)?";
const PERSON_IN_TEXT = new RegExp("(?<![\\p{L}])(" + HONORIFIC + ")\\s(" + NAME + ")", "gu");
const PERSON_PART = new RegExp("^" + HONORIFIC + "\\s" + NAME + "$", "u");
/** "Anna Berger" without a company word looks like a person when it is not the first part of the client. */
const PLAIN_NAME = /^\p{Lu}\p{Ll}+(?:\s\p{Lu}\p{Ll}+){1,2}$/u;
const COMPANY = /\b(GmbH|AG|KG|OG|e\.U\.|Ltd|Inc|LLC|Verein|Studio|Bistro|Praxis|Hotel|Café|Cafe|Shop|Gruppe|Group)\b/i;

const DATE = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}\.\s?\d{1,2}\.(?:\s?\d{2,4})?|\d{1,2}\.\s(?:Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)(?:\s\d{4})?)/i;

const RULES: [NoteType, RegExp][] = [
  ["entscheidung", /\b(entschieden|beschlossen|vereinbart|festgelegt|abgestimmt|Entscheidung|decided|agreed)\b/i],
  ["regel", /\b(ab|bis|mindestens|höchstens|maximal|max\.|mehr als|weniger als|über|unter|from|up to|at least|at most|more than|less than|over|under)\s+\d+/i],
  ["angebot", /(\d[\d.,]*\s*(€|EUR|Euro|PT|Personentage?)\b|\bBudget\b|\bAngebot\b|\bKosten\b|\bquote\b)/i],
  ["regel", /\b(darf|dürfen|nie|niemals|immer|nur|grundsätzlich|must not|never|always|only)\b/i],
  ["anforderung", /\b(soll|sollen|sollte|braucht|brauchen|benötigt|wünscht|gewünscht|möchte|möchten|muss|müssen|Ziel|Frist|Deadline|go-live|should|needs?|wants?|goal|must)\b/i],
];

const MEETING = /\b(meeting|besprechung|kick-?off|call|termin|protokoll|jour fixe|workshop|stand-?up|abstimmung|gespräch)\b/i;

const TOPICS: [string, RegExp][] = [
  ["frontend", /\b(ui|design|widget|formular|website|webseite|seite|layout|button|frontend|mobil|app)\b/i],
  ["backend", /\b(api|datenbank|server|backend|schnittstelle|database|export|import|admin)\b/i],
  ["test", /\b(test|tests|qa|abnahme|prüfen|prüft|grenzwert)/i],
  ["termin", /\b(frist|deadline|go-live|live|silvester|weihnachten)\b/i],
  ["kosten", /(€|\beur\b|budget|kosten|\bpt\b|angebot)/i],
  ["buchung", /\b(buch\w*|reserv\w*|anfrage\w*|booking)\b/i],
];

export function topicTags(text: string): string[] {
  return TOPICS.filter(([, re]) => re.test(text)).map(([tag]) => tag);
}

export function classify(statement: string): NoteType | undefined {
  // "bis 31.01." is a deadline, not a threshold
  if (/\b(bis|vor|spätestens|until|by|before)\b/i.test(statement) && DATE.test(statement) && !RULES[0]![1].test(statement)) return "anforderung";
  return RULES.find(([, re]) => re.test(statement))?.[0];
}

/** Short, readable title from a sentence: no markdown, no trailing period, at most ~56 characters. */
export function shortTitle(sentence: string): string {
  const clean = sentence.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
    .replace(/[*_`>#]/g, "").replace(/^[-–•\d.)\s]+/, "").replace(/\s+/g, " ").trim().replace(/[.:;!]+$/, "");
  if (clean.length <= 56) return clean;
  const cut = clean.slice(0, 56);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 30)).replace(/[,;:–-]+$/, "") + " …";
}

/** Bullet lines and sentences of a plain text, without headings and table rows. */
export function statements(text: string): string[] {
  return text.replace(/\r/g, "").split("\n")
    .filter(line => !/^\s*(#|\||---|```)/.test(line))
    .flatMap(line => line.split(/(?<=[.!?])\s+(?=\p{Lu}|\d)/u))
    .map(s => s.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(s => s.length >= 12 && /\p{L}{3}/u.test(s));
}

function personTitle(honorific: string, name: string) {
  const h = honorific.replace(/^Herrn$/, "Herr").replace(/^Hr\.$/, "Herr").replace(/^Fr\.$/, "Frau");
  return h + " " + name;
}

export function personsIn(text: string): string[] {
  return [...new Set([...text.matchAll(PERSON_IN_TEXT)].map(m => personTitle(m[1]!, m[2]!)))];
}

/** "Bistro Wien, Frau Huber" → organisation "Bistro Wien" and person "Frau Huber". */
export function splitClient(client: string): { org?: string; persons: string[] } {
  const parts = client.split(/\s*[,;/]\s*|\s+[–—-]\s+|\s*\n\s*/).map(s => s.trim()).filter(Boolean);
  const persons: string[] = [];
  let org: string | undefined;
  parts.forEach((part, i) => {
    const honorific = new RegExp("^(" + HONORIFIC + ")\\s(" + NAME + ")$", "u").exec(part);
    if (honorific && PERSON_PART.test(part)) persons.push(personTitle(honorific[1]!, honorific[2]!));
    else if (i > 0 && PLAIN_NAME.test(part) && !COMPANY.test(part)) persons.push(part);
    else org ??= part;
  });
  return { org, persons };
}

export interface Derive {
  name?: string;
  client: string;
  lang: Lang;
  docs: ParsedDoc[];
  project: ParsedDoc;
  tickets: Ticket[];
  senders: string[];
}

const find = (docs: ParsedDoc[], title: string) => docs.find(d => d.doc.title.toLowerCase() === title.toLowerCase());

function note(id: string, title: string, type: NoteType, body: string, tags: string[] = []): ParsedDoc {
  return { doc: { id, title, content: body }, type, tags, props: [], relations: [], body, metadata: {}, generated: true, derived: true };
}

const link = (d: ParsedDoc) => ({ target: d.doc.title, targetId: d.doc.id });

/**
 * Adds derived entity notes to `docs` (mutates relations of existing pages) and returns the new pages.
 * Curated notes win: nothing is derived for a title that already exists.
 */
export function deriveNotes({ client, lang, docs, project, tickets, senders }: Derive): ParsedDoc[] {
  const t = (de: string, vars?: Record<string, string | number>) => translateTo(lang, de, vars);
  const added: ParsedDoc[] = [];
  const all = () => [...docs, ...added];
  const relate = (from: ParsedDoc, rel: string, to: ParsedDoc) => {
    if (from !== to && !from.relations.some(r => r.rel === rel && (r.targetId === to.doc.id || r.target === to.doc.title))) {
      from.relations.push({ rel, ...link(to) });
    }
  };

  // Client organisation and contact people.
  const { org, persons } = splitClient(client);
  let orgPage = org ? find(all(), org) : undefined;
  if (org && !orgPage) {
    orgPage = note("derived:org", org, "kunde", "# " + org + "\n\n" + t("Auftraggeber von [[{project}]].", { project: project.doc.title }));
    added.push(orgPage);
    relate(orgPage, "beauftragt", project);
  }
  if (orgPage) relate(project, "kunde", orgPage);

  const personPage = (title: string, contact: boolean) => {
    let page = find(all(), title);
    if (!page) {
      const body = "# " + title + "\n\n" + (orgPage && contact ? t("Ansprechperson bei [[{org}]].", { org: orgPage.doc.title }) : t("Im Projekt erwähnt."));
      page = note("derived:person:" + title.toLowerCase(), title, "person", body);
      page.props.push(["rolle", t(contact ? "Ansprechperson" : "Beteiligte Person")]);
      added.push(page);
      if (orgPage && contact) relate(page, "arbeitet_bei", orgPage);
    }
    return page;
  };
  for (const person of persons) {
    const page = personPage(person, true);
    if (orgPage && page.derived) relate(orgPage, "ansprechperson", page);
  }
  for (const sender of senders) if (sender.trim()) personPage(sender.trim(), false);

  // Plain input (no curated type): description, notes, uploads and generic connector pages.
  const plain = [project, ...docs.filter(d => !d.generated && !d.doc.decision && (d.type === "notiz" || d.type === "quelle")
    && !d.relations.some(r => r.rel !== "verlinkt"))];
  let budget = 14;
  for (const page of plain) {
    const text = page.body.replace(/```[^\n]*\n[\s\S]*?```/g, "");
    const tags = topicTags(page.doc.title + " " + text);
    if (page !== project) {
      page.tags = [...new Set([...page.tags, ...tags])];
      if (MEETING.test(page.doc.title) || MEETING.test(text.split("\n").find(l => l.trim()) ?? "")) {
        page.type = "meeting";
        const date = DATE.exec(page.doc.title + " " + text)?.[1];
        if (date && !page.props.some(([k]) => k === "datum")) page.props.push(["datum", date]);
      }
    } else {
      project.tags = [...new Set([...project.tags, ...tags])];
    }
    for (const person of personsIn(text)) {
      const target = personPage(person, false);
      relate(page, page.type === "meeting" ? "teilnehmende" : "erwähnt", target);
    }
    let n = 0;
    for (const sentence of statements(text)) {
      if (budget <= 0 || n >= 5) break;
      const type = classify(sentence);
      if (!type) continue;
      const title = shortTitle(sentence);
      if (title.length < 8 || find(all(), title)) continue;
      const derived = note("derived:" + page.doc.id + ":" + n, title, type,
        "# " + title + "\n\n> " + sentence + "\n\n" + t("Automatisch erkannt in [[{source}]]. Eine Erkennung ist keine Freigabe.", { source: page.doc.title }),
        topicTags(sentence));
      const date = DATE.exec(sentence)?.[1];
      if (date) derived.props.push([type === "anforderung" ? "frist" : "datum", date]);
      if (page !== project) relate(derived, "quelle", page);
      if (type === "regel") relate(derived, "gilt_für", project);
      else if (type === "anforderung") relate(project, "umfasst", derived);
      else if (type === "angebot" && orgPage) relate(derived, "kunde", orgPage);
      else relate(derived, "betrifft", project);
      const linked = derived.relations.some(r => r.targetId === project.doc.id) || project.relations.some(r => r.targetId === derived.doc.id);
      if (page === project && !linked) derived.relations.push({ rel: "stammt aus", ...link(project) });
      added.push(derived);
      n++;
      budget--;
    }
  }

  // Tickets are pages too, so decisions and mentions can point at them.
  for (const ticket of tickets) {
    const page = note("ticket-" + ticket.id, ticket.title, "ticket", "# " + ticket.title + "\n\n" + (ticket.description || ""), topicTags(ticket.title + " " + ticket.description));
    page.derived = false;
    page.props.push(["ticket", ticket.key], ["status", ticket.status], ["rolle", t(ROLES[ticket.role].label)]);
    page.relations.push({ rel: "gehört zu", ...link(project) });
    added.push(page);
  }
  return added;
}
