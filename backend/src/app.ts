import type { IncomingMessage, ServerResponse } from "node:http";

type Handler = (req: IncomingMessage, res: ServerResponse) => boolean;

export interface AppParts {
  /** /api/auth, /api/invites, /api/projects (list, create), /api/projects/:id/invites */
  authApi: Handler;
  /** every other /api/projects/:id/* route and /sites/* */
  buildApi: Handler;
  /** POST /api/voice/session: token for a voice session (F08); absent in tests. */
  voiceApi?: (req: IncomingMessage, res: ServerResponse) => void;
  /** The built frontend, with index.html for client-side routes; null in development. */
  serveStatic: ((req: IncomingMessage, res: ServerResponse) => void) | null;
}

/** The request handler of the server: health check, the APIs, then the frontend. */
export function createApp({ authApi, buildApi, voiceApi, serveStatic }: AppParts) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
      return;
    }
    if (voiceApi && req.url === "/api/voice/session") {
      voiceApi(req, res);
      return;
    }
    if (authApi(req, res)) return;
    if (buildApi(req, res)) return;
    const path = (req.url ?? "/").split("?")[0]!;
    // An unknown API route is an error, not a page: without this the SPA fallback would answer with index.html and 200.
    if (path === "/api" || path.startsWith("/api/")) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify({ error: "Unbekannte Adresse." }));
      return;
    }
    if (serveStatic) {
      serveStatic(req, res);
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" }).end("No frontend build here: use the Vite dev server.");
  };
}
