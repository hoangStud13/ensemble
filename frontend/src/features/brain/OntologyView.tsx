import { AgentAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { typeIcons } from "./PageIcon";
import type { Project } from "../../lib/types";
import { ROLES } from "../../lib/roles";
import { NOTE_TYPES, relLabel, resolve, type ParsedDoc } from "./ontology";
import { useT } from "../../lib/i18n";
import { T } from "../../components/T";
import { Both } from "./Both";

export function OntologyView({ docs, project, titles, onOpen }: { project: Project; docs: ParsedDoc[]; titles: Map<string, { de: string; en: string }>; onOpen: (docId: string) => void }) {
  const t = useT();
  const types = [...new Set(docs.map(d => d.type))];
  const relations = docs.flatMap(from => from.relations.flatMap(r => {
    const to = resolve(docs, r);
    return to ? [{ from, to, rel: r.rel }] : [];
  }));
  function button(d: ParsedDoc) {
    return <button className="onto__note" onClick={() => onOpen(d.doc.id)}>
      <span>{titles.has(d.doc.id) ? <Both {...titles.get(d.doc.id)!} /> : d.doc.title}</span>
    </button>;
  }
  // What the server actually sends: every stored document, not the pages this view derives on top.
  const stored = docs.filter(d => !d.generated);
  return (
    <div className="onto">
      <section>
        <h4 className="brain__group">{t("Agentenkontext")}</h4>
        <p className="small muted">
          {t(stored.length === 1
            ? "Jeder Agent bekommt bei jedem Prompt das ganze Projektwissen mit: {n} Dokument."
            : "Jeder Agent bekommt bei jedem Prompt das ganze Projektwissen mit: {n} Dokumente.", { n: stored.length })}
          {" "}{t("Zuerst der Kontext, dann die Beschlüsse, dann die Notizen der Agenten. Sehr lange Dokumente werden gekürzt.")}
        </p>
        <div className="onto__agents">
          {project.agents.map(agent => {
            const ticket = project.tickets.find(tk => tk.id === agent.ticketId);
            return (
              <div key={agent.id} className="onto__agent">
                <AgentAvatar agent={agent} size={38} />
                <div>
                  <strong>{agent.name}</strong> <span className="small muted">{t(ROLES[agent.role].label)}</span>
                  <p className="small muted">{ticket ? `${ticket.key} · ${ticket.title}` : t("Keine aktive Aufgabe")}</p>
                </div>
              </div>
            );
          })}
        </div>
        <h4 className="brain__group">{t("Wiki-Index")}</h4>
        <p className="small muted">{t("Gemeinsame Markdown-Seiten für PM, Frontend, Backend und QA.")}</p>
        <div className="onto__types">
          {types.map(type => {
            const notes = docs.filter(d => d.type === type);
            return (
              <div key={type} className="onto__type">
                <div className="row">
                  <strong className="onto__chip"><Icon name={typeIcons[type]} size={17} /><T k={NOTE_TYPES[type].label} /></strong>
                  <span className="badge">{notes.length}</span>
                </div>
                <div className="onto__notes">
                  {notes.map(n => <span key={n.doc.id}>{button(n)}</span>)}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section>
        <h4 className="brain__group">{t("Beziehungen ({n})", { n: relations.length })}</h4>
        <p className="small muted">{t("„Erwähnt“ entsteht aus einem Titel im Text oder im zugehörigen Ticket. Eine Erwähnung bestätigt keine Regel.")}</p>
        <ul className="onto__triples">
          {relations.map(({ from, rel, to }, i) => (
            <li key={i}>
              {button(from)}
              <span className="onto__rel"><Both de={relLabel(rel, "de")} en={relLabel(rel, "en")} /> →</span>
              {button(to)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
