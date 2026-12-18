import { useState } from "react";
import { PRIORITIES, ROLE_ORDER, ROLES } from "../../lib/roles";
import type { Assignee, Priority, Role, Ticket } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { assignTicket, deleteTicket, saveTicket } from "./logic";

interface Props extends TabProps {
  ticket: Ticket;
  onClose: () => void;
}

const encode = (a?: Assignee) => (a ? `${a.kind}:${a.id}` : "");
function decode(v: string): Assignee | undefined {
  if (!v) return undefined;
  const i = v.indexOf(":");
  return { kind: v.slice(0, i) as Assignee["kind"], id: v.slice(i + 1) };
}

/** Edit an existing ticket or create a new one (when the ticket is not yet in the project). */
export function TicketDialog({ ticket, project, update, me, onClose }: Props) {
  const isNew = !project.tickets.some((t) => t.id === ticket.id);
  const [draft, setDraft] = useState(ticket);
  const [assignee, setAssignee] = useState(encode(ticket.assignee));
  const set = <K extends keyof Ticket>(k: K, v: Ticket[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const save = () => {
    update((p) => {
      let next = saveTicket(p, { ...draft, title: draft.title.trim(), assignee: ticket.assignee });
      if (assignee !== encode(ticket.assignee)) next = assignTicket(next, draft.id, decode(assignee), me);
      return next;
    });
    onClose();
  };

  const remove = () => {
    update((p) => deleteTicket(p, ticket.id));
    onClose();
  };

  return (
    <div className="overlay" onClick={onClose}>
      <form
        className="overlay__card ticket-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="row ticket-dialog__head">
          <h2>{isNew ? "Neues Ticket" : draft.key}</h2>
          <span className="muted small">{draft.createdBy === "pm" ? "vom PM-Agenten geplant" : "manuell angelegt"}</span>
        </div>

        <label className="field">
          Titel
          <input autoFocus value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="Was ist zu tun?" />
        </label>
        <label className="field">
          Beschreibung
          <textarea value={draft.description} onChange={(e) => set("description", e.target.value)} />
        </label>
        <div className="ticket-dialog__grid">
          <label className="field">
            Rolle
            <select value={draft.role} onChange={(e) => set("role", e.target.value as Role)}>
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {ROLES[r].label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Priorität
            <select value={draft.priority} onChange={(e) => set("priority", e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Zuständig
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">Niemand</option>
              <option value={encode({ kind: "human", id: me })}>Du ({me})</option>
              {project.agents.map((a) => (
                <option key={a.id} value={encode({ kind: "agent", id: a.id })}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="row ticket-dialog__actions">
          {!isNew && (
            <button type="button" className="btn btn--ghost btn--sm ticket-dialog__delete" onClick={remove}>
              Löschen
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn--sm" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn--primary btn--sm" disabled={!draft.title.trim()}>
            {isNew ? "Anlegen" : "Speichern"}
          </button>
        </div>
      </form>
    </div>
  );
}
