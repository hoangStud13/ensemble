import type { IncomingMessage } from "node:http";
import type { User } from "../../../shared/api";

/**
 * What the rest of the server needs from the account system. Implemented in auth/service.ts.
 * The session token comes only from the `Authorization: Bearer` header, never from the URL
 * (event streams use single-use stream tickets instead, see build/api.ts).
 */
export interface Auth {
  /** The logged-in user of this request, or null. */
  userFromRequest(req: IncomingMessage, url: URL): Promise<User | null>;
  /** The logged-in user; throws HttpError 401 when there is none. */
  requireUser(req: IncomingMessage, url: URL): Promise<User>;
  /** The logged-in user plus an opaque id of the session, to bind long-lived streams to it; 401 without one. */
  requireSession(req: IncomingMessage, url: URL): Promise<{ user: User; sessionId: string }>;
  /** False once the session was logged out or has expired. */
  sessionValid(sessionId: string): Promise<boolean>;
  /** Calls `listener` with the session id when a session is logged out. Returns a function that removes it. */
  onSessionEnd(listener: (sessionId: string) => void): () => void;
}
