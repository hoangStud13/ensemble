import { withInspector } from "./inspector";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import type { StreamTicket, User } from "../../../shared/api";
import type { BuildRole, BuildState, BuildTask, TicketPriority, TicketStatus } from "../../../shared/build";
import type { Auth } from "../auth/types";
import { LIMITS } from "../config/limits";
import { HttpError } from "../http/errors";
import { isSitePath } from "./parse";
import { reaches, nextTicketKey, type BuildRunner } from "./runner";
import {
  currentIteration,
  event,
  isBrainPath,
  isProjectId,
  isProtectedBrainPath,
  MAX_DOC_CHARS,
  openDecisions,
  uid,
  type ProjectStore,
} from "./store";

const ROLES: BuildRole[] = ["pm", "frontend", "backend", "qa"];
const PRIORITIES: TicketPriority[] = ["hoch", "mittel", "niedrig"];
const STATUSES: TicketStatus[] = ["backlog", "doing", "qa", "review", "done"];
/** A stream ticket is used once, within this time after it was issued. */
const STREAM_TICKET_MS = 60_000;
const MAX_STREAM_TICKETS = 10_000;
const HEARTBEAT_MS = 20_000;
const UPLOAD_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]*(\.[a-zA-Z0-9_-]+)*$/;
const RECORD_LOCKED = "Freigaben und Beschlüsse sind Protokolle und können nicht geändert oder gelöscht werden.";

const SITE_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Generated code never runs with the app's origin (sandbox gives it an opaque one), cannot submit
 * forms anywhere (form-action), and may only be framed by the app itself (frame-ancestors). 'self' in
 * frame-ancestors is the origin of the /sites URL, which is the app's origin: in production one server
 * serves both, in development the Vite server (port 5173) proxies /sites, so the browser sees 5173 for both.
 */
export const SITE_CSP = "sandbox allow-scripts allow-forms; default-src 'self' 'unsafe-inline' data:; form-action 'none'; frame-ancestors 'self'";

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const tooLarge = () => new HttpError(413, `Die Anfrage ist zu groß (höchstens ${LIMITS.bodyBytes / 1024 / 1024} MB).`);
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > LIMITS.bodyBytes) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > LIMITS.bodyBytes) throw tooLarge();
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, "Ungültige Anfrage.");
}

/** One line of text: whitespace collapsed, cut to `max`. */
function line(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Text with line breaks, cut to `max`. */
function multiline(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

/** A question, note or approval text: required, and refused (not cut) when longer than the limit. */
function shortText(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new HttpError(400, "Text fehlt.");
  if (text.length > LIMITS.textChars) throw new HttpError(400, `Der Text ist zu lang (höchstens ${LIMITS.textChars} Zeichen).`);
  return text;
}

/** A safe file name for an upload; anything that would not be a valid storage key is a 400, never a 500. */
export function uploadName(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    // "a..b" would read as a path step to a storage key check.
    .replace(/\.{2,}/g, ".")
    .replace(/^[-._]+/, "")
    .slice(0, 80)
    .replace(/[-.]+$/, "");
  if (!clean) throw new HttpError(400, "Dateiname fehlt.");
  if (!UPLOAD_NAME.test(clean)) throw new HttpError(400, "Ungültiger Dateiname.");
  return clean;
}

function formatTime(at: number): string {
  return new Date(at).toLocaleString("de-AT", { timeZone: "Europe/Vienna", dateStyle: "medium", timeStyle: "short" });
}

interface StreamTicketRecord {
  userId: string;
  projectId: string;
  sessionId: string;
  expiresAt: number;
}

export interface BuildApiOptions {
  /** Clock for stream tickets; tests move it. */
  now?: () => number;
}

/**
 * HTTP side of one project (see shared/api.ts). Every route needs a logged-in member; the acting
 * name always comes from the session. Returns false for requests it does not handle, including
 * GET/POST /api/projects and /api/projects/:id/invites, which belong to auth/api.ts.
 *
 * Every request that changes the project reads its body first and then decides on the current state
 * inside `store.exclusive`, so two requests never act on the same old state (first answer wins, ticket
 * keys, limits). Checks that must hold at the moment of the write are repeated inside `mutate`.
 */
export function createBuildApi(store: ProjectStore, runner: BuildRunner, auth: Auth, options: BuildApiOptions = {}) {
  const now = options.now ?? Date.now;
  const streamTickets = new Map<string, StreamTicketRecord>();

  /**
   * After a confirmation: once every member of the project confirmed (connected or not), the next
   * iteration starts when there is feedback (or a ticket people added) for it, otherwise the version
   * is approved and put on record with who, what and when before anything else happens.
   */
  const settle = async (id: string): Promise<void> => {
    const state = store.peek(id);
    if (state.phase !== "review" || state.members.length === 0) return;
    if (!state.members.every((m) => state.confirmed.includes(m.id))) return;

    const feedback = state.feedback.some((f) => f.iteration === state.iteration);
    const added = state.tasks.some((t) => t.iteration > state.iteration && t.status === "backlog");
    if (feedback || added) {
      runner.feedbackRound(id);
      return;
    }
    const iteration = state.iteration;
    const by = state.members.filter((m) => state.confirmed.includes(m.id)).map((m) => ({ id: m.id, name: m.name }));
    const names = by.map((b) => b.name).join(", ");
    const tickets = state.tasks.filter((t) => t.iteration === iteration);
    const record = await store.recordApproval(id, { kind: "version", by, what: `Version ${iteration} von „${state.name}“`, iteration }, (s, at) => ({
      ...s,
      phase: "approved",
      tasks: s.tasks.map((t) => (t.iteration === s.iteration && t.status === "review" ? { ...t, status: "done" as const } : t)),
      team: s.team.map((a) => ({ ...a, status: "done" as const, step: undefined, ticketId: undefined })),
      events: [...s.events, event("approval", "system", `Version ${iteration} freigegeben von ${names} am ${formatTime(at)}.`)],
    }));
    // Every approval gets its own document; a later approval of the same version never replaces it.
    await store.putBrain(id, {
      path: store.brainPathFor(store.peek(id), "freigaben", `version-${iteration}`),
      title: `Freigabe Version ${iteration}`,
      kind: "decision",
      content: `**Was:** ${record.what}\n**Wer:** ${names}\n**Wann:** ${formatTime(record.at)}\n\nTickets:\n${tickets.map((t) => `- ${t.key} ${t.title}`).join("\n")}`,
    });
  };

  /** The logged-in user and the project, when the user is a member. */
  const access = async (id: string, req: IncomingMessage, url: URL): Promise<{ user: User; sessionId: string }> => {
    const { user, sessionId } = await auth.requireSession(req, url);
    const state = await store.get(id);
    if (!state) throw new HttpError(404, "Projekt nicht gefunden.");
    if (!state.members.some((m) => m.id === user.id)) throw new HttpError(403, "Du bist kein Mitglied dieses Projekts.");
    return { user, sessionId };
  };

  const issueStreamTicket = (id: string, userId: string, sessionId: string): StreamTicket => {
    const t = now();
    if (streamTickets.size >= MAX_STREAM_TICKETS) for (const [k, v] of streamTickets) if (v.expiresAt <= t) streamTickets.delete(k);
    if (streamTickets.size >= MAX_STREAM_TICKETS) throw new HttpError(429, "Zu viele Verbindungsversuche. Bitte gleich noch einmal versuchen.");
    const ticket = randomBytes(24).toString("base64url");
    streamTickets.set(ticket, { userId, projectId: id, sessionId, expiresAt: t + STREAM_TICKET_MS });
    return { ticket };
  };

  /**
   * The event stream, opened with a single-use ticket (EventSource cannot send the Authorization
   * header). It ends when the session behind the ticket is logged out or expires, or when the user
   * is no longer a member. Leaving changes nothing in the project: presence is only shown.
   */
  const stream = async (id: string, url: URL, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const key = url.searchParams.get("ticket") ?? "";
    const ticket = streamTickets.get(key);
    if (ticket) streamTickets.delete(key);
    if (!ticket || ticket.expiresAt <= now() || ticket.projectId !== id) {
      throw new HttpError(401, "Die Verbindung ist abgelaufen. Bitte die Seite neu laden.");
    }
    if (!(await auth.sessionValid(ticket.sessionId))) throw new HttpError(401, "Bitte melde dich an.");
    const state = await store.get(id);
    if (!state) throw new HttpError(404, "Projekt nicht gefunden.");
    const isMember = (s: BuildState) => s.members.some((m) => m.id === ticket.userId);
    if (!isMember(state)) throw new HttpError(403, "Du bist kein Mitglied dieses Projekts.");

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      // nginx in front of the server would otherwise hold events back
      "X-Accel-Buffering": "no",
    });
    let ended = false;
    let unsubscribe: (() => void) | null = null;
    let offSession: (() => void) | null = null;
    const heartbeat = setInterval(() => {
      res.write(": ping\n\n");
      // Expiry is not announced; the heartbeat notices it.
      void auth.sessionValid(ticket.sessionId).then((ok) => ok || end(), () => undefined);
    }, HEARTBEAT_MS);
    const end = () => {
      if (ended) return;
      ended = true;
      clearInterval(heartbeat);
      unsubscribe?.();
      offSession?.();
      res.end();
    };
    offSession = auth.onSessionEnd((sessionId) => {
      if (sessionId === ticket.sessionId) end();
    });
    req.on("close", end);
    res.on("close", end);
    unsubscribe = store.subscribe(id, uid(), ticket.userId, (view) => {
      if (ended) return;
      if (!isMember(view)) {
        end();
        return;
      }
      res.write(`data: ${JSON.stringify(view)}\n\n`);
    });
    if (ended) unsubscribe();
  };

  const assertTicketsEditable = (state: BuildState): void => {
    if (state.phase === "building") throw new HttpError(409, "Während die Agenten arbeiten, sind Tickets gesperrt.");
    if (state.phase === "planning") throw new HttpError(409, "Der PM-Agent plant gerade, Tickets sind kurz gesperrt.");
  };

  /**
   * A change to a ticket of the version under review (or of the next round) changes what people
   * confirmed: confirmations start over, and an approved version goes back to review.
   */
  const reopensReview = (state: BuildState, ticket: BuildTask): boolean =>
    (state.phase === "review" || state.phase === "approved") && ticket.iteration >= state.iteration;

  const parseRole = (value: unknown): BuildRole => {
    if (!ROLES.includes(value as BuildRole)) throw new HttpError(400, "Rolle muss pm, frontend, backend oder qa sein.");
    return value as BuildRole;
  };

  const parsePriority = (value: unknown): TicketPriority => {
    if (!PRIORITIES.includes(value as TicketPriority)) throw new HttpError(400, "Priorität muss hoch, mittel oder niedrig sein.");
    return value as TicketPriority;
  };

  const parseDeps = (value: unknown, state: BuildState, self: string): string[] => {
    if (!Array.isArray(value)) throw new HttpError(400, "dependsOn muss eine Liste von Ticket-Ids sein.");
    const deps = [...new Set(value.map((v) => (typeof v === "string" ? v : "")))];
    for (const d of deps) {
      if (!state.tasks.some((t) => t.id === d)) throw new HttpError(400, "Abhängigkeit auf ein unbekanntes Ticket.");
      if (d === self) throw new HttpError(400, "Ein Ticket kann nicht von sich selbst abhängen.");
      if (reaches(state.tasks, d, self)) throw new HttpError(400, "Diese Abhängigkeit würde einen Kreis bilden.");
    }
    return deps.slice(0, 20);
  };

  const createTicket = (id: string, name: string, body: Record<string, unknown>): void => {
    const state = store.peek(id);
    assertTicketsEditable(state);
    const title = line(body.title, 140);
    if (!title) throw new HttpError(400, "Titel fehlt.");
    let role = parseRole(body.role);
    let agentId: string | undefined;
    if (body.agentId !== undefined && body.agentId !== null) {
      const agent = state.team.find((a) => a.id === body.agentId);
      if (!agent) throw new HttpError(400, "Unbekannter Agent.");
      // Assigning an agent decides who works it, so the ticket takes the agent's role.
      role = agent.role;
      agentId = agent.id;
    }
    const ticketId = uid();
    const dependsOn = body.dependsOn === undefined ? [] : parseDeps(body.dependsOn, state, ticketId);
    const description = multiline(body.description, 4000);
    const priority = body.priority === undefined ? "mittel" : parsePriority(body.priority);
    store.mutate(id, (s) => {
      assertTicketsEditable(s);
      if (s.tasks.length >= LIMITS.tickets) throw new HttpError(409, `Höchstens ${LIMITS.tickets} Tickets pro Projekt.`);
      // In review the current iteration is closed: a new ticket belongs to the next one and reopens the round.
      const closed = s.phase === "review" || s.phase === "approved";
      const ticket: BuildTask = {
        id: ticketId,
        key: nextTicketKey(s),
        title,
        description,
        role,
        priority,
        status: "backlog",
        agentId,
        createdBy: "user",
        dependsOn,
        iteration: closed ? s.iteration + 1 : currentIteration(s),
      };
      return {
        ...s,
        ...(closed ? { phase: "review" as const, confirmed: [] } : {}),
        tasks: [...s.tasks, ticket],
        events: [...s.events, event("task", name, `${name} hat ${ticket.key} angelegt: ${title}`, { ticketId, to: agentId ?? "team" })],
      };
    });
  };

  const patchTicket = (id: string, name: string, ticketId: string, body: Record<string, unknown>): void => {
    const state = store.peek(id);
    assertTicketsEditable(state);
    const ticket = state.tasks.find((t) => t.id === ticketId);
    if (!ticket) throw new HttpError(404, "Ticket nicht gefunden.");
    const patch: Partial<BuildTask> = {};
    const changes: string[] = [];
    if (body.title !== undefined) {
      const title = line(body.title, 140);
      if (!title) throw new HttpError(400, "Titel fehlt.");
      patch.title = title;
      changes.push("Titel");
    }
    if (body.description !== undefined) {
      patch.description = multiline(body.description, 4000);
      changes.push("Beschreibung");
    }
    if (body.role !== undefined) {
      patch.role = parseRole(body.role);
      changes.push(`Rolle ${patch.role}`);
    }
    if (body.priority !== undefined) {
      patch.priority = parsePriority(body.priority);
      changes.push(`Priorität ${patch.priority}`);
    }
    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status as TicketStatus)) throw new HttpError(400, "Status muss backlog, doing, qa, review oder done sein.");
      patch.status = body.status as TicketStatus;
      changes.push(`Status ${patch.status}`);
    }
    if (body.agentId === null) {
      patch.agentId = undefined;
      changes.push("Zuweisung entfernt");
    } else if (body.agentId !== undefined) {
      const agent = state.team.find((a) => a.id === body.agentId);
      if (!agent) throw new HttpError(400, "Unbekannter Agent.");
      patch.agentId = agent.id;
      // The agent works in its own role; an explicit role in the same request must agree.
      if (patch.role && patch.role !== agent.role) throw new HttpError(400, "Der Agent passt nicht zur Rolle des Tickets.");
      patch.role = agent.role;
      changes.push(`zugewiesen an ${agent.name}`);
    }
    if (body.dependsOn !== undefined) {
      patch.dependsOn = parseDeps(body.dependsOn, state, ticketId);
      changes.push("Abhängigkeiten");
    }
    if (changes.length === 0) throw new HttpError(400, "Keine Änderung angegeben.");
    if (patch.role && patch.agentId === undefined && body.agentId === undefined) {
      // A new role without a new agent: the old agent may not fit any more.
      const current = state.team.find((a) => a.id === ticket.agentId);
      if (current && current.role !== patch.role) patch.agentId = undefined;
    }
    store.mutate(id, (s) => {
      assertTicketsEditable(s);
      const reopen = reopensReview(s, ticket);
      const note = reopen && (s.confirmed.length > 0 || s.phase === "approved") ? " (Bestätigungen zurückgesetzt)" : "";
      return {
        ...s,
        ...(reopen ? { phase: "review" as const, confirmed: [] } : {}),
        tasks: s.tasks.map((t) => (t.id === ticketId ? { ...t, ...patch } : t)),
        events: [...s.events, event("task", name, `${name} hat ${ticket.key} geändert: ${changes.join(", ")}${note}`, { ticketId, to: patch.agentId ?? undefined })],
      };
    });
  };

  const deleteTicket = (id: string, name: string, ticketId: string): void => {
    const state = store.peek(id);
    assertTicketsEditable(state);
    const ticket = state.tasks.find((t) => t.id === ticketId);
    if (!ticket) throw new HttpError(404, "Ticket nicht gefunden.");
    store.mutate(id, (s) => {
      const reopen = reopensReview(s, ticket);
      const note = reopen && (s.confirmed.length > 0 || s.phase === "approved") ? " (Bestätigungen zurückgesetzt)" : "";
      return {
        ...s,
        ...(reopen ? { phase: "review" as const, confirmed: [] } : {}),
        tasks: s.tasks.filter((t) => t.id !== ticketId).map((t) => (t.dependsOn.includes(ticketId) ? { ...t, dependsOn: t.dependsOn.filter((d) => d !== ticketId) } : t)),
        decisions: s.decisions.map((d) => (d.ticketId === ticketId ? { ...d, ticketId: undefined } : d)),
        team: s.team.map((a) => (a.ticketId === ticketId ? { ...a, ticketId: undefined } : a)),
        events: [...s.events, event("task", name, `${name} hat ${ticket.key} gelöscht: ${ticket.title}${note}`)],
      };
    });
  };

  /**
   * First valid answer wins (F07): checked and written in one step, stored durably, then recorded
   * as a decision document in the brain. A restart after the answer can never reopen the question.
   */
  const answerDecision = async (id: string, name: string, decisionId: string, body: Record<string, unknown>): Promise<void> => {
    const decision = store.peek(id).decisions.find((d) => d.id === decisionId);
    if (!decision) throw new HttpError(404, "Rückfrage nicht gefunden.");
    const option = typeof body.option === "string" ? body.option.trim() : "";
    if (!decision.options.includes(option)) throw new HttpError(400, "Diese Antwort steht nicht zur Auswahl.");
    const at = Date.now();
    store.mutate(id, (s) => {
      const d = s.decisions.find((x) => x.id === decisionId);
      if (!d) throw new HttpError(404, "Rückfrage nicht gefunden.");
      if (d.answer) throw new HttpError(409, `Die Rückfrage wurde schon von ${d.answer.by} beantwortet: ${d.answer.option}`);
      return {
        ...s,
        decisions: s.decisions.map((x) => (x.id === decisionId ? { ...x, answer: { option, by: name, at } } : x)),
        events: [...s.events, event("decision", name, `${name} hat entschieden: ${d.text} → ${option}`, { ticketId: d.ticketId, to: d.agentId })],
      };
    });
    await store.persist(id);
    const state = store.peek(id);
    const agent = state.team.find((a) => a.id === decision.agentId);
    const ticket = state.tasks.find((t) => t.id === decision.ticketId);
    await store.putBrain(id, {
      path: store.brainPathFor(state, "beschluesse", decision.text),
      title: `Beschluss: ${decision.text}`.slice(0, 120),
      kind: "decision",
      content: `**Frage:** ${decision.text}\n**Antwort:** ${option}\n**Entschieden von:** ${name} am ${formatTime(at)}\n**Gefragt von:** ${agent?.name ?? "Agent"}${ticket ? `\n**Ticket:** ${ticket.key} ${ticket.title}` : ""}\n\nZur Auswahl standen: ${decision.options.join(" · ")}`,
    });
    runner.decisionAnswered(id);
  };

  const post = async (id: string, action: string, user: User, body: Record<string, unknown>): Promise<void> => {
    const name = user.name;
    const state = store.peek(id);

    if (action === "uploads") {
      if (state.phase === "building") throw new HttpError(409, "Während die Agenten arbeiten, sind Uploads gesperrt.");
      const file = uploadName(body.name);
      const content = typeof body.content === "string" ? body.content : "";
      if (!content.trim()) throw new HttpError(400, "Die Datei ist leer.");
      if (content.length > MAX_DOC_CHARS) throw new HttpError(413, "Die Datei ist zu groß.");
      const replaces = state.uploads.some((u) => u.name === file);
      if (state.uploads.length >= LIMITS.uploads && !replaces) throw new HttpError(409, `Höchstens ${LIMITS.uploads} Dateien pro Projekt.`);
      if (state.brain.length >= LIMITS.brainDocs && !replaces) throw new HttpError(409, `Höchstens ${LIMITS.brainDocs} Dokumente im Second Brain.`);
      await store.putUpload(id, file, content, name);
      store.addEvent(id, "system", name, `${name} hat ${file} hochgeladen (Second Brain, Kontext).`);
    } else if (action === "tickets") {
      createTicket(id, name, body);
    } else if (action === "start") {
      if (runner.isRunning(id)) throw new HttpError(409, state.phase === "planning" ? "Der PM-Agent plant gerade." : "Die Agenten arbeiten bereits.");
      if (state.phase !== "setup" && state.phase !== "planning") throw new HttpError(409, "Starten ist nur vor dem Lauf möglich.");
      if (openDecisions(state).length > 0) throw new HttpError(409, "Bitte zuerst alle Rückfragen beantworten.");
      if (state.team.length === 0) throw new HttpError(409, "Das Projekt hat noch kein Team.");
      store.addEvent(id, "system", name, `${name} hat den Lauf gestartet.`);
      if (!runner.start(id)) throw new HttpError(409, "Die Agenten arbeiten bereits.");
    } else if (action === "feedback") {
      const note = shortText(body.text);
      // A new note changes what everyone agreed to, so all confirmations start over.
      store.mutate(id, (s) => {
        if (s.phase !== "review" && s.phase !== "approved") throw new HttpError(409, "Anmerkungen sind erst möglich, wenn das Team fertig ist.");
        if (s.feedback.length >= LIMITS.feedback) throw new HttpError(409, `Höchstens ${LIMITS.feedback} Anmerkungen pro Projekt.`);
        return {
          ...s,
          phase: "review",
          confirmed: [],
          feedback: [...s.feedback, { id: uid(), by: name, text: note, at: Date.now(), iteration: s.iteration }],
          events: [...s.events, event("feedback", name, note)],
        };
      });
    } else if (action === "questions") {
      const question = shortText(body.text);
      const qid = uid();
      store.mutate(id, (s) => {
        if (s.phase !== "review" && s.phase !== "approved") throw new HttpError(409, "Fragen sind erst möglich, wenn das Team fertig ist.");
        // Every question is one AI call: one at a time per project.
        if (s.questions.filter((q) => !q.answer).length >= LIMITS.openQuestions) throw new HttpError(409, "Die vorige Frage wird noch beantwortet. Bitte kurz warten.");
        if (s.questions.length >= LIMITS.questions) throw new HttpError(409, `Höchstens ${LIMITS.questions} Fragen pro Projekt.`);
        return { ...s, questions: [...s.questions, { id: qid, by: name, text: question, at: Date.now() }] };
      });
      runner.answer(id, qid);
    } else if (action === "confirm") {
      store.mutate(id, (s) => {
        if (s.phase !== "review") throw new HttpError(409, "Bestätigen ist nur in der Durchsicht möglich.");
        if (s.confirmed.includes(user.id)) return s;
        const open = s.feedback.filter((f) => f.iteration === s.iteration).length;
        return {
          ...s,
          confirmed: [...s.confirmed, user.id],
          events: [...s.events, event("confirm", name, `${name} hat Version ${s.iteration} bestätigt${open ? ` (mit ${open} Anmerkung(en))` : ""}.`)],
        };
      });
      await settle(id);
    } else if (action === "approvals") {
      const text = shortText(body.text);
      if (store.approvals(id).length >= LIMITS.approvals) throw new HttpError(409, `Höchstens ${LIMITS.approvals} Freigaben pro Projekt.`);
      await store.recordApproval(id, { kind: "release", by: [{ id: user.id, name }], what: text, iteration: state.iteration }, (s) => ({
        ...s,
        events: [...s.events, event("approval", name, `${name} hat freigegeben: ${text}`)],
      }));
    } else {
      throw new HttpError(404, "Unbekannte Aktion.");
    }
  };

  const brainPut = async (id: string, name: string, body: Record<string, unknown>): Promise<void> => {
    const state = store.peek(id);
    const title = line(body.title, 120);
    if (!title) throw new HttpError(400, "Titel fehlt.");
    const content = multiline(body.content, MAX_DOC_CHARS + 1);
    if (content.length > MAX_DOC_CHARS) throw new HttpError(413, "Das Dokument ist zu groß.");
    let path: string;
    if (body.path !== undefined && body.path !== null && body.path !== "") {
      path = typeof body.path === "string" ? body.path : "";
      if (!isBrainPath(path)) throw new HttpError(400, "Ungültiger Pfad.");
    } else {
      path = store.brainPathFor(state, "kontext", title);
    }
    const existing = state.brain.find((b) => b.path === path);
    if (isProtectedBrainPath(path) || existing?.kind === "decision") throw new HttpError(403, RECORD_LOCKED);
    if (!existing && state.brain.length >= LIMITS.brainDocs) throw new HttpError(409, `Höchstens ${LIMITS.brainDocs} Dokumente im Second Brain.`);
    const source = body.source === undefined || body.source === null ? existing?.source : line(body.source, 40) || undefined;
    // People's documents are context; editing an agent note keeps what it is.
    await store.putBrain(id, { path, title, content, kind: existing?.kind ?? "context", source });
    store.addEvent(id, "system", name, `${name} hat „${title}“ im Second Brain ${existing ? "geändert" : "angelegt"}.`);
  };

  const brainDelete = async (id: string, name: string, url: URL): Promise<void> => {
    const path = url.searchParams.get("path") ?? "";
    const entry = store.peek(id).brain.find((b) => b.path === path);
    if (!entry || !isBrainPath(path)) throw new HttpError(404, "Dokument nicht gefunden.");
    if (isProtectedBrainPath(path) || entry.kind === "decision") throw new HttpError(403, RECORD_LOCKED);
    await store.removeBrain(id, path);
    store.addEvent(id, "system", name, `${name} hat „${entry.title}“ aus dem Second Brain gelöscht.`);
  };

  const site = async (id: string, path: string, res: ServerResponse): Promise<void> => {
    const file = path || "index.html";
    const state = await store.get(id);
    if (!state?.site || !isSitePath(file) || !state.site.files.includes(file)) throw new HttpError(404, "Nicht gefunden.");
    const stored = await store.storage.get(store.siteKey(id, file));
    if (!stored) throw new HttpError(404, "Nicht gefunden.");
    // Pages get the inspector, so the preview can list their sections and let people pick an element.
    const data = extname(file) === ".html" ? withInspector(stored) : stored;
    res
      .writeHead(200, {
        "Content-Type": SITE_TYPES[extname(file)] ?? "application/octet-stream",
        "Content-Length": data.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": SITE_CSP,
      })
      .end(data);
  };

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    let url: URL;
    let parts: string[];
    try {
      url = new URL(req.url ?? "/", "http://localhost");
      parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return false;
    }
    const isSite = parts[0] === "sites";
    // /api/projects itself and the invite route belong to the account handler.
    const isApi = parts[0] === "api" && parts[1] === "projects" && parts.length >= 4 && parts[3] !== "invites";
    if (!isApi && !isSite) return false;

    const run = async (): Promise<void> => {
      if (isSite) {
        const id = parts[1] ?? "";
        if (req.method !== "GET" || !isProjectId(id)) throw new HttpError(404, "Nicht gefunden.");
        await site(id, parts.slice(2).join("/"), res);
        return;
      }
      const id = parts[2]!;
      const action = parts[3]!;
      if (!isProjectId(id)) throw new HttpError(404, "Projekt nicht gefunden.");
      const method = req.method ?? "GET";
      const rest = parts.slice(4);

      // The stream authenticates with its ticket, not with the Authorization header.
      if (rest.length === 0 && method === "GET" && action === "stream") {
        await stream(id, url, req, res);
        return;
      }
      const { user, sessionId } = await access(id, req, url);

      if (rest.length === 0 && method === "POST" && action === "stream-ticket") {
        json(res, 200, issueStreamTicket(id, user.id, sessionId));
        return;
      }
      if (rest.length === 0 && method === "GET" && action === "state") {
        json(res, 200, store.view(store.peek(id)));
        return;
      }
      if (rest.length === 0 && method === "GET" && action === "brain") {
        json(res, 200, await store.readBrain(id));
        return;
      }

      let change: (body: Record<string, unknown>) => Promise<void> | void;
      if (rest.length === 0 && action === "brain") {
        if (method === "PUT") change = (body) => brainPut(id, user.name, body);
        else if (method === "DELETE") change = () => brainDelete(id, user.name, url);
        else throw new HttpError(405, "Methode nicht erlaubt.");
      } else if (action === "tickets" && rest.length === 1 && method === "PATCH") {
        change = (body) => patchTicket(id, user.name, rest[0]!, body);
      } else if (action === "tickets" && rest.length === 1 && method === "DELETE") {
        change = () => deleteTicket(id, user.name, rest[0]!);
      } else if (action === "decisions" && rest.length === 2 && rest[1] === "answer" && method === "POST") {
        change = (body) => answerDecision(id, user.name, rest[0]!, body);
      } else if (rest.length === 0 && method === "POST") {
        change = (body) => post(id, action, user, body);
      } else {
        throw new HttpError(404, "Unbekannte Aktion.");
      }
      // Body first, then decide on the state as it is now, one request per project at a time.
      const body = method === "DELETE" ? {} : await readJson(req);
      await store.exclusive(id, () => change(body));
      json(res, 200, store.view(store.peek(id)));
    };

    run().catch((err: unknown) => {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error("api error:", err);
      if (res.headersSent) res.end();
      else json(res, status, { error: err instanceof HttpError ? err.message : "Interner Fehler." });
    });
    return true;
  };
}
