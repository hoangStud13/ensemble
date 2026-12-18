import { useState } from "react";
import { PRIORITIES, ROLE_ORDER, ROLES } from "../../lib/roles";
import { useBuild } from "../../lib/build";
import type { TicketPatch } from "../../../../shared/api";
import type { BuildRole, BuildTask, TicketPriority } from "../../../../shared/build";
import { LOCK_REASON, useLive } from "./live";

interface Props {
  /** The ticket to edit; null creates a new one. */
  ticket: BuildTask | null;
  onClose: () => void;
}

/** Edit an existing ticket or create a new one. The server decides; this only sends the change. */
export function TicketDialog({ ticket, onClose }: Props) {
  const { createTicket, updateTicket, deleteTicket, busy, actionError } = useBuild();
  const { team, tasks, locked } = useLive();
  const [title, setTitle] = useState(ticket?.title ?? "");
  const [description, setDescription] = useState(ticket?.description ?? "");
  const [role, setRole] = useState<BuildRole>(ticket?.role ?? "frontend");
  const [priority, setPriority] = useState<TicketPriority>(ticket?.priority ?? "mittel");
  const [agentId, setAgentId] = useState(ticket?.agentId ?? "");
  const [dependsOn, setDependsOn] = useState<string[]>(ticket?.dependsOn ?? []);
  const disabled = locked || busy;

  /** Only what really changed: the server logs every field it receives and checks agent against role. */
  const changes = (t: BuildTask): TicketPatch => {
    const patch: TicketPatch = {};
    if (title.trim() !== t.title) patch.title = title.trim();
    if (description !== t.description) patch.description = description;
    if (priority !== t.priority) patch.priority = priority;
    const sameDeps = dependsOn.length === t.dependsOn.length && dependsOn.every((d) => t.dependsOn.includes(d));
    if (!sameDeps) patch.dependsOn = dependsOn;
    const agentChanged = (agentId || null) !== (t.agentId ?? null);
    if (agentChanged) patch.agentId = agentId || null;
    // A newly picked agent brings its own role; the server derives it, so the role is only sent without one.
    if (role !== t.role && !(agentChanged && agentId)) patch.role = role;
    return patch;
  };

  // The dialog closes only when the server took the change; otherwise it stays open with the input.
  const save = async () => {
    if (disabled || !title.trim()) return;
    let ok: boolean;
    if (ticket) {
      const patch = changes(ticket);
      ok = Object.keys(patch).length === 0 || (await updateTicket(ticket.id, patch));
    } else {
      ok = await createTicket({ title: title.trim(), description, role, priority, agentId: agentId || undefined, dependsOn });
    }
    if (ok) onClose();
  };

  const remove = async () => {
    if (!ticket || disabled) return;
    if (await deleteTicket(ticket.id)) onClose();
  };

  // The ticket's role follows the picked agent; a role that no longer fits drops the agent (as the server does).
  const pickAgent = (id: string) => {
    setAgentId(id);
    const agent = team.find((a) => a.id === id);
    if (agent) setRole(agent.role);
  };
  const pickRole = (next: BuildRole) => {
    setRole(next);
    if (team.find((a) => a.id === agentId)?.role !== next) setAgentId("");
  };

  const others = tasks.filter((t) => t.id !== ticket?.id);
  const toggleDep = (id: string) => setDependsOn((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  return (
    <div className="overlay" onClick={onClose}>
      <form
        className="overlay__card ticket-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="row ticket-dialog__head">
          <h2>{ticket ? ticket.key : "Neues Ticket"}</h2>
          <span className="muted small">
            {ticket ? (ticket.createdBy === "pm" ? "vom PM-Agenten geplant" : "manuell angelegt") : ""}
          </span>
        </div>

        {locked && <p className="board__lock small">{LOCK_REASON}</p>}

        <label className="field">
          Titel
          <input autoFocus value={title} disabled={disabled} onChange={(e) => setTitle(e.target.value)} placeholder="Was ist zu tun?" />
        </label>
        <label className="field">
          Beschreibung
          <textarea value={description} disabled={disabled} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="ticket-dialog__grid">
          <label className="field">
            Rolle
            <select value={role} disabled={disabled} onChange={(e) => pickRole(e.target.value as BuildRole)}>
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {ROLES[r].label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Priorität
            <select value={priority} disabled={disabled} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Zuständig
            <select value={agentId} disabled={disabled} onChange={(e) => pickAgent(e.target.value)}>
              <option value="">Niemand</option>
              {team.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {others.length > 0 && (
          <fieldset className="ticket-dialog__deps" disabled={disabled}>
            <legend className="small muted">Wartet auf</legend>
            {others.map((t) => (
              <label key={t.id} className="ticket-dialog__dep small">
                <input type="checkbox" checked={dependsOn.includes(t.id)} onChange={() => toggleDep(t.id)} />
                <span className="ticket__key">{t.key}</span> {t.title}
              </label>
            ))}
          </fieldset>
        )}

        {ticket?.report && <div className="ticket__report small">{ticket.report}</div>}

        {actionError && <p className="form-error" role="alert">{actionError}</p>}

        <div className="row ticket-dialog__actions">
          {ticket && (
            <button type="button" className="btn btn--ghost btn--sm ticket-dialog__delete" disabled={disabled} onClick={() => void remove()}>
              Löschen
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn--sm" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn--primary btn--sm" disabled={disabled || !title.trim()}>
            {ticket ? "Speichern" : "Anlegen"}
          </button>
        </div>
      </form>
    </div>
  );
}
