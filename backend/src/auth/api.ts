import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ContextDoc, Invite, InviteInfo, ProjectCreate, ProjectSummary, TeamMemberInput } from "../../../shared/api";
import type { BuildMember, BuildRole, BuildState } from "../../../shared/build";
import { isProjectId } from "../build/store";
import { LIMITS } from "../config/limits";
import { HttpError } from "../http/errors";
import type { InviteService } from "./invites";
import { tokenFromRequest, type AuthService } from "./service";

const SMALL_BODY = 64 * 1024;
// Project creation carries the context documents.
const PROJECT_BODY = LIMITS.projectBodyBytes;
const HOUR_MS = 60 * 60 * 1000;
const MAX_CONTEXT_DOCS = 40;
const MAX_CONTEXT_CHARS = 400_000;
const MAX_DESCRIPTION = 20_000;
const MAX_TEAM = 8;
const ROLE_NAMES: Record<BuildRole, string> = { pm: "PM", frontend: "Frontend", backend: "Backend", qa: "QA" };
const AGENT_ID = /^[a-zA-Z0-9_-]{1,40}$/;

/** What this API needs from the project store (build/store.ts). */
export interface ProjectPort {
  get(id: string): Promise<BuildState | null>;
  view(state: BuildState): BuildState;
  create(id: string, input: ProjectCreate, owner: BuildMember): Promise<BuildState>;
  addMember(id: string, member: BuildMember): Promise<BuildState>;
  updateMember(id: string, userId: string, patch: { name?: string; avatar?: number }): Promise<void>;
}

/** What this API needs from the agent runner (build/runner.ts). */
export interface PlannerPort {
  plan(id: string): void;
}

export interface AuthApiDeps {
  auth: AuthService;
  invites: InviteService;
  store: ProjectPort;
  runner: PlannerPort;
  /** Clock for the per-hour project limit; tests move it. */
  now?: () => number;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const tooLarge = () => new HttpError(413, `Die Anfrage ist zu groß (höchstens ${limit >= 1024 * 1024 ? `${limit / 1024 / 1024} MB` : `${limit / 1024} KB`}).`);
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw tooLarge();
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

/** One line of text: whitespace collapsed, cut to length. */
function line(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/**
 * Client address for throttling. Behind the nginx of the deployment every request comes from
 * localhost; nginx appends the real address as the last X-Forwarded-For entry.
 */
function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const last = (Array.isArray(forwarded) ? forwarded.join(",") : forwarded ?? "").split(",").pop()?.trim();
  return last || req.socket.remoteAddress || "";
}

function newProjectId(): string {
  // Unguessable, because the built site under /sites/<id>/ is public.
  const id = randomBytes(12).toString("base64url");
  if (!isProjectId(id)) throw new Error("generated project id does not pass isProjectId");
  return id;
}

export function parseProjectCreate(body: Record<string, unknown>): ProjectCreate {
  const name = line(body.name, 80);
  if (!name) throw new HttpError(400, "Projektname fehlt.");
  const client = line(body.client, 80);
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length > MAX_DESCRIPTION) throw new HttpError(400, `Die Beschreibung ist zu lang (höchstens ${MAX_DESCRIPTION} Zeichen).`);

  if (body.context !== undefined && !Array.isArray(body.context)) throw new HttpError(400, "Ungültiger Projektkontext.");
  const rawContext = (body.context as unknown[] | undefined) ?? [];
  if (rawContext.length > MAX_CONTEXT_DOCS) throw new HttpError(400, `Höchstens ${MAX_CONTEXT_DOCS} Kontext-Dokumente pro Projekt.`);
  const context: ContextDoc[] = [];
  rawContext.forEach((raw, i) => {
    const doc = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const content = typeof doc.content === "string" ? doc.content : "";
    const title = line(doc.title, 120) || `Kontext ${i + 1}`;
    if (content.length > MAX_CONTEXT_CHARS) throw new HttpError(413, `Das Dokument „${title}“ ist zu groß (höchstens 400 000 Zeichen).`);
    // An empty text field in the form is not a document.
    if (!content.trim()) return;
    const source = line(doc.source, 40);
    context.push(source ? { title, content, source } : { title, content });
  });
  if (!description && context.length === 0) throw new HttpError(400, "Beschreibe, was gebaut werden soll.");

  if (body.team !== undefined && !Array.isArray(body.team)) throw new HttpError(400, "Ungültiges Team.");
  const rawTeam = (body.team as unknown[] | undefined) ?? [];
  if (rawTeam.length > MAX_TEAM) throw new HttpError(400, `Höchstens ${MAX_TEAM} Agenten pro Team.`);
  const ids = new Set<string>();
  const team: TeamMemberInput[] = rawTeam.map((raw) => {
    const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const role = typeof a.role === "string" ? a.role : "";
    if (!(role in ROLE_NAMES)) throw new HttpError(400, "Unbekannte Rolle im Team.");
    const r = role as BuildRole;
    let id = typeof a.id === "string" && AGENT_ID.test(a.id) ? a.id : "";
    if (!id || ids.has(id)) id = `${r}-${randomBytes(4).toString("hex")}`;
    ids.add(id);
    const avatar = typeof a.avatar === "number" && Number.isInteger(a.avatar) && a.avatar >= 0 ? a.avatar : undefined;
    const member: TeamMemberInput = { id, role: r, name: line(a.name, 40) || ROLE_NAMES[r] };
    if (avatar !== undefined) member.avatar = avatar;
    return member;
  });

  return { name, client, description, context, team };
}

function summary(state: BuildState): ProjectSummary {
  return {
    id: state.projectId,
    name: state.name,
    client: state.client,
    description: state.description,
    createdAt: state.createdAt,
    phase: state.phase,
    iteration: state.iteration,
    members: state.members.length,
    tickets: state.tasks.length,
    ticketsDone: state.tasks.filter((t) => t.status === "done").length,
    agentsWorking: state.team.filter((a) => a.status === "working").length,
  };
}

/**
 * HTTP side of accounts, the project list and invites:
 *   /api/auth/register | login | me | logout
 *   GET|POST /api/projects                 list of the user's projects, create one
 *   POST     /api/projects/:id/invites     the project's join link
 *   GET      /api/invites/:token           public info for the join page
 *   POST     /api/invites/:token/accept    join
 * Every other /api/projects/:id/* route belongs to build/api.ts. Returns false when the request is not for this API.
 */
export function createAuthApi({ auth, invites, store, runner, now = Date.now }: AuthApiDeps) {
  const isMember = (state: BuildState, userId: string) => state.members.some((m) => m.id === userId);
  /** When each user created projects within the last hour; every creation starts a paid planning call. */
  const recentCreations = new Map<string, number[]>();
  /** Users creating a project right now, so parallel requests cannot all pass the limits. */
  const creating = new Set<string>();

  const checkProjectLimits = async (userId: string): Promise<void> => {
    const since = now() - HOUR_MS;
    const recent = (recentCreations.get(userId) ?? []).filter((t) => t > since);
    recentCreations.set(userId, recent);
    if (recent.length >= LIMITS.projectsPerUserPerHour) {
      throw new HttpError(429, `Du hast in der letzten Stunde schon ${LIMITS.projectsPerUserPerHour} Projekte angelegt. Bitte versuche es später erneut.`);
    }
    let owned = 0;
    for (const id of await auth.projectIds(userId)) {
      const state = await store.get(id);
      if (state?.members.some((m) => m.id === userId && m.role === "owner")) owned++;
    }
    if (owned >= LIMITS.projectsPerUser) throw new HttpError(409, `Du kannst höchstens ${LIMITS.projectsPerUser} eigene Projekte haben.`);
  };

  const authRoute = async (action: string, method: string, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    if (action === "register" && method === "POST") {
      json(res, 201, await auth.register(await readJson(req, SMALL_BODY), clientIp(req)));
    } else if (action === "login" && method === "POST") {
      json(res, 200, await auth.login(await readJson(req, SMALL_BODY), clientIp(req)));
    } else if (action === "logout" && method === "POST") {
      await auth.logout(tokenFromRequest(req, url));
      json(res, 200, { ok: true });
    } else if (action === "me" && method === "GET") {
      json(res, 200, await auth.requireUser(req, url));
    } else if (action === "me" && method === "PATCH") {
      const user = await auth.requireUser(req, url);
      const updated = await auth.updateProfile(user.id, await readJson(req, SMALL_BODY));
      // The project member lists keep a copy of name and avatar.
      for (const id of await auth.projectIds(user.id)) {
        try {
          await store.updateMember(id, user.id, { name: updated.name, avatar: updated.avatar });
        } catch (err) {
          console.error(`[${id}] could not update member:`, (err as Error).message);
        }
      }
      json(res, 200, updated);
    } else if (["register", "login", "logout", "me"].includes(action)) {
      throw new HttpError(405, "Methode nicht erlaubt.");
    } else {
      throw new HttpError(404, "Nicht gefunden.");
    }
  };

  const listProjects = async (userId: string): Promise<ProjectSummary[]> => {
    const out: ProjectSummary[] = [];
    for (const id of await auth.projectIds(userId)) {
      const state = await store.get(id);
      // Gone, or the index is ahead of a membership that was never written: not listed.
      if (state && isMember(state, userId)) out.push(summary(state));
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  };

  const createProject = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    const user = await auth.requireUser(req, url);
    const input = parseProjectCreate(await readJson(req, PROJECT_BODY));
    if (creating.has(user.id)) throw new HttpError(429, "Ein Projekt wird gerade angelegt. Bitte einen Moment warten.");
    creating.add(user.id);
    try {
      await checkProjectLimits(user.id);
      const id = newProjectId();
      const owner: BuildMember = { id: user.id, name: user.name, role: "owner", joinedAt: Date.now() };
      if (user.avatar !== undefined) owner.avatar = user.avatar;
      const state = await store.create(id, input, owner);
      recentCreations.set(user.id, [...(recentCreations.get(user.id) ?? []), now()]);
      await auth.addProject(user.id, id);
      runner.plan(id);
      json(res, 201, store.view(state));
    } finally {
      creating.delete(user.id);
    }
  };

  const createInvite = async (id: string, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    const user = await auth.requireUser(req, url);
    const state = await store.get(id);
    if (!state) throw new HttpError(404, "Projekt nicht gefunden.");
    if (!isMember(state, user.id)) throw new HttpError(403, "Du bist kein Mitglied dieses Projekts.");
    const invite = await invites.forProject(id, user);
    json(res, 200, { token: invite.token, projectId: invite.projectId } satisfies Invite);
  };

  const inviteRoute = async (token: string, action: string | undefined, method: string, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
    if (action === undefined && method === "GET") {
      const invite = await invites.resolve(token);
      const state = invite ? await store.get(invite.projectId) : null;
      if (!invite || !state) throw new HttpError(404, "Diese Einladung ist nicht mehr gültig.");
      const info: InviteInfo = { projectId: state.projectId, name: state.name, client: state.client, invitedBy: invite.createdByName, members: state.members.length };
      json(res, 200, info);
    } else if (action === "accept" && method === "POST") {
      const user = await auth.requireUser(req, url);
      const invite = await invites.resolve(token);
      const state = invite ? await store.get(invite.projectId) : null;
      if (!invite || !state) throw new HttpError(404, "Diese Einladung ist nicht mehr gültig.");
      if (!isMember(state, user.id)) {
        const member: BuildMember = { id: user.id, name: user.name, role: "member", joinedAt: Date.now() };
        if (user.avatar !== undefined) member.avatar = user.avatar;
        await store.addMember(invite.projectId, member);
      }
      await auth.addProject(user.id, invite.projectId);
      json(res, 200, { projectId: invite.projectId });
    } else if (action === undefined || action === "accept") {
      throw new HttpError(405, "Methode nicht erlaubt.");
    } else {
      throw new HttpError(404, "Nicht gefunden.");
    }
  };

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      return false;
    }
    // Ids and tokens are plain ASCII, so the raw segments need no decoding.
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "api") return false;
    const method = req.method ?? "GET";

    let run: () => Promise<void>;
    if (parts[1] === "auth" && parts.length === 3) {
      run = () => authRoute(parts[2], method, req, res, url);
    } else if (parts[1] === "auth") {
      run = async () => {
        throw new HttpError(404, "Nicht gefunden.");
      };
    } else if (parts[1] === "invites") {
      run = async () => {
        if (parts.length < 3 || parts.length > 4) throw new HttpError(404, "Nicht gefunden.");
        await inviteRoute(parts[2], parts[3], method, req, res, url);
      };
    } else if (parts[1] === "projects" && parts.length === 2) {
      run = async () => {
        if (method === "GET") json(res, 200, await listProjects((await auth.requireUser(req, url)).id));
        else if (method === "POST") await createProject(req, res, url);
        else throw new HttpError(405, "Methode nicht erlaubt.");
      };
    } else if (parts[1] === "projects" && parts.length === 4 && parts[3] === "invites") {
      run = async () => {
        if (method !== "POST") throw new HttpError(405, "Methode nicht erlaubt.");
        if (!isProjectId(parts[2])) throw new HttpError(404, "Projekt nicht gefunden.");
        await createInvite(parts[2], req, res, url);
      };
    } else {
      return false;
    }

    run().catch((err: unknown) => {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error("auth api error:", err);
      if (res.headersSent) res.end();
      else json(res, status, { error: err instanceof HttpError ? err.message : "Interner Fehler." });
    });
    return true;
  };
}
