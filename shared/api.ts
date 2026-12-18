// HTTP contract between frontend and server. Types only: every import must be `import type`.
//
// Auth: every route except register, login and GET /api/invites/:token needs a session token,
// sent as `Authorization: Bearer <token>`, and only there: never in a URL, where it would end up
// in access logs. EventSource cannot set headers, so the client first fetches a stream ticket
// (single use, valid for one minute) and opens the stream with `?ticket=<ticket>`. Errors are `{ "error": "<German message>" }` with a fitting
// status: 400 invalid input, 401 not logged in, 403 not a member, 404 unknown, 409 not allowed
// in this phase or already decided.
//
// The name of the acting person always comes from the session, never from the request body.
//
// Accounts
//   POST   /api/auth/register                    RegisterInput        → Session
//   POST   /api/auth/login                       LoginInput           → Session
//   GET    /api/auth/me                                               → User
//   PATCH  /api/auth/me                          ProfilePatch         → User
//   POST   /api/auth/logout                                           → { ok: true }
//
// Projects and members
//   GET    /api/projects                                              → ProjectSummary[]   (projects the user is a member of)
//   POST   /api/projects                         ProjectCreate        → BuildState         (creator becomes owner, PM starts planning)
//   POST   /api/projects/:id/invites                                  → Invite             (any member; one link per project, reused)
//   GET    /api/invites/:token                                        → InviteInfo         (public, for the join page)
//   POST   /api/invites/:token/accept                                 → { projectId }      (logged-in user becomes a member)
//
// One project (members only)
//   GET    /api/projects/:id/state                                    → BuildState
//   POST   /api/projects/:id/stream-ticket                            → StreamTicket
//   GET    /api/projects/:id/stream?ticket=                           → text/event-stream, each message one BuildState
//   GET    /api/projects/:id/brain                                    → BrainFile[]
//   PUT    /api/projects/:id/brain               BrainDocInput        → BuildState         (create or replace a document)
//   DELETE /api/projects/:id/brain?path=                              → BuildState
//   POST   /api/projects/:id/uploads             UploadInput          → BuildState         (stored as a context document in the brain)
//   POST   /api/projects/:id/tickets             TicketInput          → BuildState         (not while building)
//   PATCH  /api/projects/:id/tickets/:ticketId   TicketPatch          → BuildState         (not while building)
//   DELETE /api/projects/:id/tickets/:ticketId                        → BuildState         (not while building)
//   POST   /api/projects/:id/decisions/:decisionId/answer  DecisionAnswer → BuildState     (first valid answer wins, later ones get 409)
//   POST   /api/projects/:id/start                                    → BuildState         (phase setup, no open decision)
//   POST   /api/projects/:id/feedback            TextInput            → BuildState         (phase review; in approved it reopens the review)
//   POST   /api/projects/:id/questions           TextInput            → BuildState         (phase review or approved)
//   POST   /api/projects/:id/confirm                                  → BuildState         (phase review)
//   POST   /api/projects/:id/approvals           TextInput            → BuildState         (logs a release by the session user, event kind "approval")
//
// Built site (public, ids are unguessable): GET /sites/:id/<file>

import type { BuildPhase, BuildRole, TicketPriority, TicketStatus } from "./build";

export interface User {
  id: string;
  name: string;
  email: string;
  /** Seed of the chosen pixel avatar */
  avatar?: number;
}

export interface Session {
  token: string;
  user: User;
}

export interface RegisterInput {
  name: string;
  email: string;
  /** At least 8 characters */
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface ProfilePatch {
  name?: string;
  avatar?: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  client: string;
  description: string;
  createdAt: number;
  phase: BuildPhase;
  iteration: number;
  members: number;
  tickets: number;
  ticketsDone: number;
  /** Agents working right now */
  agentsWorking: number;
}

/** A piece of project context given at creation: typed text, an uploaded file or a connector document. */
export interface ContextDoc {
  title: string;
  content: string;
  /** Where it came from, e.g. "Text", "Upload", "Slack" (connectors are mocked for now) */
  source?: string;
}

export interface TeamMemberInput {
  /** Optional; the server assigns one when missing */
  id?: string;
  role: BuildRole;
  name: string;
  avatar?: number;
}

export interface ProjectCreate {
  name: string;
  client: string;
  /** What should be built: the prompt for the PM agent */
  description: string;
  /** Stored in the knowledge base and sent along with every agent prompt */
  context: ContextDoc[];
  /** Empty means the standard team: PM, Frontend, Backend, QA */
  team: TeamMemberInput[];
}

export interface Invite {
  token: string;
  projectId: string;
}

export interface InviteInfo {
  projectId: string;
  name: string;
  client: string;
  invitedBy: string;
  members: number;
}

export interface BrainDocInput {
  /** Where it came from, e.g. "Slack"; kept from the existing document when omitted */
  source?: string;
  /** Existing path to replace; without it the server derives one from the title */
  path?: string;
  title: string;
  content: string;
}

export interface UploadInput {
  name: string;
  content: string;
}

export interface TicketInput {
  title: string;
  description?: string;
  role: BuildRole;
  priority?: TicketPriority;
  agentId?: string;
  dependsOn?: string[];
}

export interface TicketPatch {
  title?: string;
  description?: string;
  role?: BuildRole;
  priority?: TicketPriority;
  status?: TicketStatus;
  /** null removes the assignment */
  agentId?: string | null;
  dependsOn?: string[];
}

export interface DecisionAnswer {
  option: string;
}

export interface StreamTicket {
  ticket: string;
}

/** At most 1000 characters. */
export interface TextInput {
  text: string;
}
