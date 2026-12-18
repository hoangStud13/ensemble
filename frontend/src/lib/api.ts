// Typed client for every route in shared/api.ts. The session token is set by the store;
// errors come back as `Error` with the server's German message.
import type {
  BrainDocInput,
  Invite,
  InviteInfo,
  LoginInput,
  ProfilePatch,
  ProjectCreate,
  ProjectSummary,
  RegisterInput,
  Session,
  StreamTicket,
  TicketInput,
  TextInput,
  TicketPatch,
  UploadInput,
  User,
} from "../../../shared/api";
import type { BrainFile, BuildState } from "../../../shared/build";
import { API_BASE } from "./config";

/** Error of a failed request; `status` is 0 when the server could not be reached. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const OFFLINE_MESSAGE = "Der Server ist nicht erreichbar. Läuft das Backend?";

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setApiToken(next: string | null): void {
  token = next;
}

/** Called when the server rejects the session token (expired or logged out elsewhere). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const sentToken = token;
  if (sentToken) headers.Authorization = `Bearer ${sentToken}`;

  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, OFFLINE_MESSAGE);
  }

  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const message = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : null;
    // Only a rejected token logs out; a wrong password on the login form is a 401 without one.
    if (res.status === 401 && sentToken && sentToken === token) onUnauthorized?.();
    // Proxy errors (backend down) have no JSON body.
    if (!message && res.status >= 500) throw new ApiError(0, OFFLINE_MESSAGE);
    throw new ApiError(res.status, message ?? `Anfrage fehlgeschlagen (${res.status}).`);
  }
  if (data === null) throw new ApiError(0, OFFLINE_MESSAGE);
  return data as T;
}

const p = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

export const api = {
  // Accounts
  register: (input: RegisterInput) => request<Session>("POST", "/api/auth/register", input),
  login: (input: LoginInput) => request<Session>("POST", "/api/auth/login", input),
  me: () => request<User>("GET", "/api/auth/me"),
  updateMe: (patch: ProfilePatch) => request<User>("PATCH", "/api/auth/me", patch),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout"),

  // Projects and members
  projects: () => request<ProjectSummary[]>("GET", "/api/projects"),
  createProject: (input: ProjectCreate) => request<BuildState>("POST", "/api/projects", input),
  invite: (id: string) => request<Invite>("POST", `${p(id)}/invites`),
  inviteInfo: (inviteToken: string) => request<InviteInfo>("GET", `/api/invites/${encodeURIComponent(inviteToken)}`),
  acceptInvite: (inviteToken: string) =>
    request<{ projectId: string }>("POST", `/api/invites/${encodeURIComponent(inviteToken)}/accept`),

  // One project
  state: (id: string) => request<BuildState>("GET", `${p(id)}/state`),
  streamTicket: (id: string) => request<StreamTicket>("POST", `${p(id)}/stream-ticket`),
  brain: (id: string) => request<BrainFile[]>("GET", `${p(id)}/brain`),
  saveBrainDoc: (id: string, doc: BrainDocInput) => request<BuildState>("PUT", `${p(id)}/brain`, doc),
  deleteBrainDoc: (id: string, path: string) =>
    request<BuildState>("DELETE", `${p(id)}/brain?path=${encodeURIComponent(path)}`),
  upload: (id: string, input: UploadInput) => request<BuildState>("POST", `${p(id)}/uploads`, input),
  createTicket: (id: string, input: TicketInput) => request<BuildState>("POST", `${p(id)}/tickets`, input),
  updateTicket: (id: string, ticketId: string, patch: TicketPatch) =>
    request<BuildState>("PATCH", `${p(id)}/tickets/${encodeURIComponent(ticketId)}`, patch),
  deleteTicket: (id: string, ticketId: string) =>
    request<BuildState>("DELETE", `${p(id)}/tickets/${encodeURIComponent(ticketId)}`),
  answerDecision: (id: string, decisionId: string, option: string) =>
    request<BuildState>("POST", `${p(id)}/decisions/${encodeURIComponent(decisionId)}/answer`, { option }),
  start: (id: string) => request<BuildState>("POST", `${p(id)}/start`),
  feedback: (id: string, text: string) => request<BuildState>("POST", `${p(id)}/feedback`, { text } satisfies TextInput),
  question: (id: string, text: string) => request<BuildState>("POST", `${p(id)}/questions`, { text } satisfies TextInput),
  confirm: (id: string) => request<BuildState>("POST", `${p(id)}/confirm`),
  approval: (id: string, text: string) => request<BuildState>("POST", `${p(id)}/approvals`, { text } satisfies TextInput),
};

/** EventSource cannot send headers; the stream takes a single-use ticket instead, so the session token never goes into a URL. */
export function streamUrl(projectId: string, ticket: string): string {
  return `${API_BASE}${p(projectId)}/stream?ticket=${encodeURIComponent(ticket)}`;
}

/** Full link another person opens to join a project. */
export function joinUrl(inviteToken: string): string {
  return `${location.origin}${location.pathname}#/join/${encodeURIComponent(inviteToken)}`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
