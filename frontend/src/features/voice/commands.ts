import type { Assignee, Priority, Project, Role, TicketStatus } from "../../lib/types";
import { ROLE_ORDER } from "../../lib/roles";
import { logEntry } from "../../lib/store";
import { assignTicket, assigneeName, moveTicket, newTicket, saveTicket } from "../board/logic";

function targets(project: Project, me: string) {
  const people = [...new Set([me, ...project.members.map((m) => m.name)])];
  return [
    ...people.map((name) => ({
      name, role: "human", value: { kind: "human", id: name } as Assignee,
    })),
    ...project.agents.map((a) => ({
      name: a.name, role: a.role, value: { kind: "agent", id: a.id } as Assignee,
    })),
  ];
}

const normalize = (s: string) => s.trim().toLowerCase();
const priorities = { high: "hoch", medium: "mittel", low: "niedrig" } as const;

function field(value: unknown, limit: number, optional = false) {
  if (optional && value == null) return "";
  if (typeof value !== "string" || (!optional && !value.trim()) || value.length > limit) {
    throw new Error("Invalid or missing field. Please rephrase.");
  }
  return value.trim();
}

function resolve(project: Project, me: string, value: unknown) {
  const name = normalize(field(value, 120));
  if (name === "me") return { kind: "human" as const, id: me };
  const all = targets(project, me);
  // Speech may split role names or use a non-breaking hyphen. Keep personal names exact.
  const role = name.replace(/^the\s+/, "").replace(/[\s_\p{Pd}]+/gu, " ")
    .replace(/ ?agent$/, "").replace(/^(front|back) end$/, "$1end");
  const matches = all.filter(t => normalize(t.name) === name || (t.role !== "human" && t.role === role));
  if (matches.length !== 1) throw new Error("Unknown or ambiguous assignee. Ask for an exact name.");
  return matches[0].value;
}

function priority(value: unknown): Priority {
  const key = field(value, 8);
  if (!Object.hasOwn(priorities, key)) throw new Error("Choose high, medium or low priority.");
  return priorities[key as keyof typeof priorities];
}

export function lookup(project: Project, me: string, selection: string, query: unknown) {
  const term = normalize(field(query, 160, true));
  const matches = project.tickets.filter(t => normalize(t.key) === term);
  const results = matches.length ? matches : project.tickets.filter(t => normalize(t.title).includes(term) || normalize(t.key).includes(term));
  return {
    selection: project.tickets.find(t => t.id === selection)?.key ?? null,
    assignees: targets(project, me).slice(0, 20).map(t => ({ name: t.name.slice(0, 60), role: t.role, status: project.agents.find(a => a.id === t.value.id)?.status })),
    tickets: results.slice(0, 10).map(t => ({
      key: t.key, title: t.title.slice(0, 100), priority: t.priority, status: t.status,
      assignee: t.assignee ? assigneeName(project, t.assignee).slice(0, 60) : null,
    })),
    total: results.length,
  };
}


function readRole(input: unknown) {
  const role = field(input, 12) as Role;
  if (!ROLE_ORDER.includes(role)) throw new Error("Unknown role.");
  return role;
}

function readAssignee(project: Project, me: string, value: unknown) {
  if (normalize(field(value, 120)) === "none") return undefined;
  return resolve(project, me, value);
}

function audit(project: Project, me: string, summary: string) {
  const event = logEntry(me, "Sprachbefehl · " + summary, "agent");
  return { ...project, log: [...project.log, event] };
}

export function execute(project: Project, me: string, input: Record<string, unknown>) {
  const action = input.action;
  if (action === "rename") {
    const target = resolve(project, me, input.agent);
    const agent = project.agents.find(a => target.kind === "agent" && a.id === target.id);
    if (!agent) throw new Error("Only agents can be renamed.");
    const name = field(input.name, 48);
    if (targets(project, me).some(t => normalize(t.name) === normalize(name))) {
      throw new Error("This name is already in use.");
    }
    const summary = `${agent.name} heißt jetzt ${name}`;
    const agents = project.agents.map(a => a.id === agent.id ? { ...a, name } : a);
    return { next: audit({ ...project, agents }, me, summary), summary, ticketId: "", result: { renamed: name } };
  }

  let next = project;
  let id: string;
  let summary: string;
  if (action === "create") {
    const title = field(input.title, 160);
    const duplicate = project.tickets.find(t => normalize(t.title) === normalize(title));
    if (duplicate) throw new Error(`The title already exists on ${duplicate.key}. Ask if it should be updated.`);
    const ticket = {
      ...newTicket(project), title, role: readRole(input.role), createdBy: "pm" as const,
      priority: priority(input.priority), description: field(input.description, 1200, true),
    };
    id = ticket.id;
    const target = field(input.assignee, 120, true);
    const assignee = target ? readAssignee(project, me, target) : undefined;
    next = saveTicket(project, ticket);
    if (assignee) next = assignTicket(next, id, assignee, me);
    summary = `${ticket.key} angelegt · ${title} · ${ticket.priority}`;
    if (assignee) summary += " · " + assigneeName(project, assignee);
  } else {
    const key = normalize(field(input.key, 40));
    const matches = project.tickets.filter(t => normalize(t.key) === key);
    if (matches.length !== 1) throw new Error("No unique ticket. Use lookup and ask for the ticket key.");
    const ticket = matches[0];
    id = ticket.id;
    if (action === "assign") {
      const to = readAssignee(project, me, input.assignee);
      if (ticket.assignee?.id !== to?.id || ticket.assignee?.kind !== to?.kind) {
        next = assignTicket(project, id, to, me);
      }
      summary = to ? `${ticket.key} zugewiesen an ${assigneeName(project, to)}` : `${ticket.key} · Zuweisung aufgehoben`;
    } else if (action === "priority") {
      const value = priority(input.priority);
      if (ticket.priority !== value) next = saveTicket(project, { ...ticket, priority: value });
      summary = `${ticket.key} · Priorität ${value}`;
    } else if (action === "move") {
      const status = field(input.status, 12) as TicketStatus;
      if (!["backlog", "doing", "qa", "review"].includes(status)) throw new Error("Approval requires a human.");
      next = moveTicket(project, id, status);
      const labels = {backlog:"Backlog", doing:"In Arbeit", qa:"QA-Prüfung", review:"Freigabe", done:"Erledigt"};
      summary = `${ticket.key} → ${labels[status]}`;
    } else if (action === "edit") {
      const title = field(input.title, 160, true) || ticket.title;
      const description = field(input.description, 1200, true) || ticket.description;
      const role = input.role ? readRole(input.role) : ticket.role;
      if (title !== ticket.title || description !== ticket.description || role !== ticket.role) {
        next = saveTicket(project, { ...ticket, title, description, role });
      }
      summary = `${ticket.key} bearbeitet · ${title}`;
    } else {
      throw new Error("Unsupported action.");
    }
  }

  const ticket = next.tickets.find(t => t.id === id)!;
  const changed = next !== project;
  if (!changed) summary = ticket.key + " · Bereits aktuell";
  else if (action !== "assign" || !ticket.assignee) next = audit(next, me, summary);
  return {
    next, summary, ticketId: id,
    result: { changed, key: ticket.key, title: ticket.title, status: ticket.status, priority: ticket.priority,
      assignee: ticket.assignee ? assigneeName(next, ticket.assignee) : null },
  };
}
