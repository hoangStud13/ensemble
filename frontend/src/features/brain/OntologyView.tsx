import { AgentAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { typeIcons } from "./PageIcon";
import type { Project } from "../../lib/types";
import { ROLES } from "../../lib/roles";
import { NOTE_TYPES, resolve, type ParsedDoc } from "./ontology";

export function OntologyView({ docs, project, onOpen }: { project: Project; docs: ParsedDoc[]; onOpen: (docId: string) => void }) {
  const types = [...new Set(docs.map(d => d.type))];
  const relations = docs.flatMap(from => from.relations.flatMap(r => {
    const to = resolve(docs, r);
    return to ? [{ from, to, rel: r.rel }] : [];
  }));
  function button(d: ParsedDoc) {
    return <button className="onto__note" onClick={() => onOpen(d.doc.id)}>
      <span>{d.doc.title}</span>
    </button>;
  }
  // What the server actually sends: every stored document, not the pages this view derives on top.
  const stored = docs.filter(d => !d.generated);
  return (
    <div className="onto">
      <section>
        <h4 className="brain__group">Agentenkontext</h4>
        <p className="small muted">
          Jeder Agent bekommt bei jedem Prompt das ganze Projektwissen mit: {stored.length} Dokument{stored.length === 1 ? "" : "e"}.
          Zuerst der Kontext, dann die Beschlüsse, dann die Notizen der Agenten. Sehr lange Dokumente werden gekürzt.
        </p>
        <div className="onto__agents">
          {project.agents.map(agent => {
            const ticket = project.tickets.find(t => t.id === agent.ticketId);
            return (
              <div key={agent.id} className="onto__agent">
                <AgentAvatar agent={agent} size={38} />
                <div>
                  <strong>{agent.name}</strong> <span className="small muted">{ROLES[agent.role].label}</span>
                  <p className="small muted">{ticket ? `${ticket.key} · ${ticket.title}` : "Keine aktive Aufgabe"}</p>
                </div>
              </div>
            );
          })}
        </div>
        <h4 className="brain__group">Wiki-Index</h4>
        <p className="small muted">Gemeinsame Markdown-Seiten für PM, Frontend, Backend und QA.</p>
        <div className="onto__types">
          {types.map(t => {
            const notes = docs.filter(d => d.type === t);
            return (
              <div key={t} className="onto__type">
                <div className="row">
                  <strong className="onto__chip"><Icon name={typeIcons[t]} size={17} />{NOTE_TYPES[t].label}</strong>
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
        <h4 className="brain__group">Beziehungen · {relations.length}</h4>
        <p className="small muted">„Erwähnt“ entsteht aus einem Titel im Text oder im zugehörigen Ticket. Eine Erwähnung bestätigt keine Regel.</p>
        <ul className="onto__triples">
          {relations.map(({ from, rel, to }, i) => (
            <li key={i}>
              {button(from)}
              <span className="onto__rel">{rel.replaceAll("_", " ")} →</span>
              {button(to)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
