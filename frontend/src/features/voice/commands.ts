// F08: voice tool calls → server ticket changes. No React and no server in here: the caller passes the
// board actions (useBuild in the app, fakes in the tests). Errors are English, the voice agent speaks them;
// summaries are German UI text through translate().
import type { TicketInput, TicketPatch } from "../../../../shared/api";
import { translate } from "../../lib/i18n";
import { COLUMNS, ROLE_ORDER } from "../../lib/roles";
import type { Agent, Priority, Project, Role, Ticket, TicketStatus } from "../../lib/types";

/** Server actions. Each resolves to null when the server took the change, otherwise to its refusal ("" if unknown). */
export interface BoardActions {
  createTicket(input: TicketInput): Promise<string | null>;
  updateTicket(ticketId: string, patch: TicketPatch): Promise<string | null>;
  /** The board after the last accepted change */
  latest(): Project;
}

/** The server refused a change. `message` is for the voice agent, `reason` is the server's own (German) text. */
export class BoardRefusal extends Error {
  constructor(message: string, readonly reason = "") {
    super(message);
  }
}

const normalize = (s: string) => s.trim().toLowerCase();
const sameTitle = (a: string, b: string) => normalize(a).replace(/\s+/g, " ") === normalize(b).replace(/\s+/g, " ");
const priorities = { high: "hoch", medium: "mittel", low: "niedrig" } as const;
const NOT_PEOPLE = "Tickets can only be assigned to agents, not to people. Name an agent or a unique role.";

function field(value: unknown, limit: number, optional = false) {
  if (optional && value == null) return "";
  if (typeof value !== "string" || (!optional && !value.trim()) || value.length > limit) {
    throw new Error("Invalid or missing field. Please rephrase.");
  }
  return value.trim();
}

/** The agent meant by a spoken name or role; people are recognised only to refuse them clearly. */
function resolve(project: Project, me: string, value: unknown): Agent {
  const name = normalize(field(value, 120));
  if (name === "me" || normalize(me) === name || project.members.some(m => normalize(m.name) === name)) {
    throw new Error(NOT_PEOPLE);
  }
  // Speech may split role names or use a non-breaking hyphen. Keep personal names exact.
  const role = name.replace(/^the\s+/, "").replace(/[\s_\p{Pd}]+/gu, " ")
    .replace(/ ?agent$/, "").replace(/^(front|back) end$/, "$1end");
  const matches = project.agents.filter(a => normalize(a.name) === name || a.role === role);
  if (matches.length !== 1) throw new Error("Unknown or ambiguous assignee. Ask for an exact name.");
  return matches[0];
}

function priority(value: unknown): Priority {
  const key = field(value, 8);
  if (!Object.hasOwn(priorities, key)) throw new Error("Choose high, medium or low priority.");
  return priorities[key as keyof typeof priorities];
}

function readRole(input: unknown) {
  const role = field(input, 12) as Role;
  if (!ROLE_ORDER.includes(role)) throw new Error("Unknown role.");
  return role;
}

/** undefined: "none" (unassign) */
function readAssignee(project: Project, me: string, value: unknown) {
  if (normalize(field(value, 120)) === "none") return undefined;
  return resolve(project, me, value);
}

const agentName = (project: Project, t: Ticket) =>
  t.assignee ? project.agents.find(a => a.id === t.assignee!.id)?.name ?? null : null;

export function lookup(project: Project, _me: string, selection: string, query: unknown) {
  const term = normalize(field(query, 160, true));
  const matches = project.tickets.filter(t => normalize(t.key) === term);
  const results = matches.length ? matches : project.tickets.filter(t => normalize(t.title).includes(term) || normalize(t.key).includes(term));
  return {
    selection: project.tickets.find(t => t.id === selection)?.key ?? null,
    assignees: project.agents.slice(0, 20).map(a => ({ name: a.name.slice(0, 60), role: a.role, status: a.status })),
    tickets: results.slice(0, 10).map(t => ({
      key: t.key, title: t.title.slice(0, 100), priority: t.priority, status: t.status,
      assignee: agentName(project, t)?.slice(0, 60) ?? null,
    })),
    total: results.length,
  };
}

function refused(reason: string | null): never {
  throw new BoardRefusal("The board refused the change." + (reason ? " Reason: " + reason : ""), reason ?? "");
}

function report(project: Project, ticket: Ticket, changed: boolean) {
  return { changed, key: ticket.key, title: ticket.title, role: ticket.role, status: ticket.status,
    priority: ticket.priority, assignee: agentName(project, ticket) };
}

export async function execute(project: Project, me: string, input: Record<string, unknown>, board: BoardActions) {
  const action = input.action;
  if (action === "rename") throw new Error("Renaming agents is not supported. Agent names are set when the project is created.");

  if (action === "create") {
    const title = field(input.title, 140);
    const duplicate = project.tickets.find(t => sameTitle(t.title, title));
    if (duplicate) throw new Error(`The title already exists on ${duplicate.key}. Ask if it should be updated.`);
    const role = readRole(input.role);
    const value = priority(input.priority);
    const description = field(input.description, 1200, true);
    const target = field(input.assignee, 120, true);
    const agent = target ? readAssignee(project, me, target) : undefined;
    if (agent && agent.role !== role) {
      throw new Error(`${agent.name} works as ${agent.role}, the ticket is for ${role}. Choose a matching agent or leave it unassigned.`);
    }
    const ticket: TicketInput = { title, role, priority: value, ...(description ? { description } : {}), ...(agent ? { agentId: agent.id } : {}) };
    const refusal = await board.createTicket(ticket);
    if (refusal !== null) refused(refusal);
    const next = board.latest();
    const known = new Set(project.tickets.map(t => t.id));
    const fresh = next.tickets.filter(t => !known.has(t.id));
    const created = fresh.find(t => sameTitle(t.title, title)) ?? fresh.at(-1);
    if (!created) return { summary: translate("Ticket angelegt · {title}", { title }), ticketId: "", result: { changed: true, title } };
    let summary = translate("{key} angelegt · {title}", { key: created.key, title: created.title });
    if (agent) summary += " · " + agent.name;
    return { summary, ticketId: created.id, result: report(next, created, true) };
  }

  const key = normalize(field(input.key, 40));
  const matches = project.tickets.filter(t => normalize(t.key) === key);
  if (matches.length !== 1) throw new Error("No unique ticket. Use lookup and ask for the ticket key.");
  const ticket = matches[0];

  let patch: TicketPatch = {};
  let summary: string;
  if (action === "assign") {
    const to = readAssignee(project, me, input.assignee);
    if ((ticket.assignee?.id ?? null) !== (to?.id ?? null)) patch = { agentId: to?.id ?? null };
    summary = to ? translate("{key} zugewiesen an {name}", { key: ticket.key, name: to.name })
      : translate("{key} · Zuweisung aufgehoben", { key: ticket.key });
  } else if (action === "priority") {
    const value = priority(input.priority);
    if (ticket.priority !== value) patch = { priority: value };
    summary = translate("{key} · Priorität {priority}", { key: ticket.key, priority: translate(value) });
  } else if (action === "move") {
    const status = field(input.status, 12) as TicketStatus;
    if (!["backlog", "doing", "qa", "review"].includes(status)) throw new Error("Approval requires a human.");
    if (ticket.status !== status) patch = { status };
    const label = COLUMNS.find(c => c.id === status)!.label;
    summary = `${ticket.key} → ${translate(label)}`;
  } else if (action === "edit") {
    const title = field(input.title, 140, true);
    const description = field(input.description, 1200, true);
    const role = input.role ? readRole(input.role) : ticket.role;
    if (title && title !== ticket.title) patch.title = title;
    if (description && description !== ticket.description) patch.description = description;
    if (role !== ticket.role) patch.role = role;
    summary = translate("{key} bearbeitet · {title}", { key: ticket.key, title: title || ticket.title });
  } else {
    throw new Error("Unsupported action.");
  }

  if (Object.keys(patch).length === 0) {
    return { summary: translate("{key} · Bereits aktuell", { key: ticket.key }), ticketId: ticket.id,
      result: report(project, ticket, false) };
  }
  const refusal = await board.updateTicket(ticket.id, patch);
  if (refusal !== null) refused(refusal);
  const next = board.latest();
  const updated = next.tickets.find(t => t.id === ticket.id) ?? ticket;
  return { summary, ticketId: ticket.id, result: report(next, updated, true) };
}
