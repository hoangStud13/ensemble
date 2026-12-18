import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import type { BuildInit, BuildRole, BuildState } from "../../../shared/build";
import { isSitePath } from "./parse";
import type { BuildRunner } from "./runner";
import { isProjectId, uid, type ProjectStore } from "./store";

const MAX_BODY_BYTES = 1_000_000;
const MAX_UPLOAD_CHARS = 400_000;
const MAX_UPLOADS = 40;
const MAX_TEAM = 8;
const ROLES = new Set<string>(["pm", "frontend", "backend", "qa"]);

const SITE_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Die Datei ist zu groß (höchstens 1 MB).");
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

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Display name of the person acting. Shown as text only, so length is all that is limited. */
function person(value: unknown): string {
  const name = text(value, 40);
  if (!name) throw new HttpError(400, "Name fehlt.");
  return name;
}

function uploadName(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .slice(0, 80);
  if (!clean) throw new HttpError(400, "Dateiname fehlt.");
  return clean;
}

function parseInit(body: Record<string, unknown>): BuildInit {
  const team = Array.isArray(body.team) ? body.team : [];
  return {
    name: text(body.name, 80) || "Projekt",
    client: text(body.client, 80),
    description: text(body.description, 600),
    team: team.slice(0, MAX_TEAM).flatMap((raw) => {
      const a = raw as Record<string, unknown>;
      const id = text(a?.id, 40);
      const role = text(a?.role, 10);
      if (!id || !ROLES.has(role)) return [];
      return [{ id, role: role as BuildRole, name: text(a.name, 40) || role, avatar: typeof a.avatar === "number" ? a.avatar : undefined }];
    }),
  };
}

/**
 * HTTP side of the build flow:
 *   GET  /api/projects/:id/stream?name=   state as server-sent events, one snapshot per change
 *   POST /api/projects/:id/init | uploads | start | feedback | questions | confirm
 *   GET  /api/projects/:id/brain          knowledge base of the project
 *   GET  /sites/:id/<file>                the built static site, for the preview frame
 * Returns false when the request is not for this API.
 */
export function createBuildApi(store: ProjectStore, runner: BuildRunner) {
  /** Everyone connected confirmed: run the next iteration, or approve when there is nothing to change. */
  const settle = (id: string): void => {
    let state: BuildState;
    try {
      state = store.peek(id);
    } catch {
      return;
    }
    if (state.phase !== "review" || state.confirmed.length === 0) return;
    const present = store.presentNames(id);
    if (present.length === 0 || !present.every((n) => state.confirmed.includes(n))) return;

    const open = state.feedback.filter((f) => f.iteration === state.iteration);
    if (open.length > 0) {
      runner.start(id);
      return;
    }
    store.mutate(id, (s) => ({
      ...s,
      phase: "approved",
      events: [
        ...s.events,
        { id: uid(), at: Date.now(), kind: "system" as const, from: "system", text: `Version ${s.iteration} freigegeben von ${s.confirmed.join(", ")}.` },
      ],
    }));
  };

  const loaded = async (id: string): Promise<BuildState> => {
    const state = await store.get(id);
    if (!state) throw new HttpError(404, "Projekt nicht gefunden.");
    return state;
  };

  const stream = async (id: string, url: URL, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const name = person(url.searchParams.get("name"));
    await loaded(id);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      // nginx in front of the server would otherwise hold events back
      "X-Accel-Buffering": "no",
    });
    const send = (state: BuildState) => res.write(`data: ${JSON.stringify(state)}\n\n`);
    const unsubscribe = store.subscribe(id, uid(), name, send);
    const heartbeat = setInterval(() => res.write(": ping\n\n"), 20_000);
    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
      // Someone leaving can complete the round for the people who are still here.
      settle(id);
    });
  };

  const post = async (id: string, action: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = await readJson(req);

    if (action === "init") {
      json(res, 200, store.view(await store.init(id, parseInit(body))));
      return;
    }

    const state = await loaded(id);

    if (action === "uploads") {
      if (state.phase === "building") throw new HttpError(409, "Während die Agenten arbeiten, sind Uploads gesperrt.");
      const name = uploadName(body.name);
      const content = typeof body.content === "string" ? body.content : "";
      if (!content.trim()) throw new HttpError(400, "Die Datei ist leer.");
      if (content.length > MAX_UPLOAD_CHARS) throw new HttpError(413, "Die Datei ist zu groß.");
      if (state.uploads.length >= MAX_UPLOADS && !state.uploads.some((u) => u.name === name)) throw new HttpError(409, `Höchstens ${MAX_UPLOADS} Dateien pro Projekt.`);
      const by = person(body.by);
      await store.putUpload(id, name, content);
      store.mutate(id, (s) => ({
        ...s,
        uploads: [...s.uploads.filter((u) => u.name !== name), { id: uid(), name, size: Buffer.byteLength(content), by, at: Date.now() }],
      }));
    } else if (action === "start") {
      if (state.phase !== "setup") throw new HttpError(409, "Der Lauf wurde schon gestartet.");
      if (state.team.length === 0) throw new HttpError(409, "Das Projekt hat noch kein Team.");
      const by = person(body.by);
      store.addEvent(id, { kind: "system", from: by, text: `${by} hat den Lauf gestartet.` });
      if (!runner.start(id)) throw new HttpError(409, "Es läuft bereits ein Lauf.");
    } else if (action === "feedback") {
      if (state.phase !== "review" && state.phase !== "approved") throw new HttpError(409, "Anmerkungen sind erst möglich, wenn das Team fertig ist.");
      const by = person(body.by);
      const note = text(body.text, 500);
      if (!note) throw new HttpError(400, "Text fehlt.");
      // A new note changes what everyone agreed to, so all confirmations start over.
      store.mutate(id, (s) => ({
        ...s,
        phase: "review",
        confirmed: [],
        feedback: [...s.feedback, { id: uid(), by, text: note, at: Date.now(), iteration: s.iteration }],
        events: [...s.events, { id: uid(), at: Date.now(), kind: "feedback" as const, from: by, text: note }],
      }));
    } else if (action === "questions") {
      if (state.phase !== "review" && state.phase !== "approved") throw new HttpError(409, "Fragen sind erst möglich, wenn das Team fertig ist.");
      const by = person(body.by);
      const question = text(body.text, 500);
      if (!question) throw new HttpError(400, "Text fehlt.");
      const qid = uid();
      store.mutate(id, (s) => ({ ...s, questions: [...s.questions, { id: qid, by, text: question, at: Date.now() }] }));
      runner.answer(id, qid);
    } else if (action === "confirm") {
      if (state.phase !== "review") throw new HttpError(409, "Bestätigen ist nur in der Durchsicht möglich.");
      const by = person(body.by);
      if (!state.confirmed.includes(by)) {
        store.mutate(id, (s) => ({
          ...s,
          confirmed: [...s.confirmed, by],
          events: [...s.events, { id: uid(), at: Date.now(), kind: "confirm" as const, from: by, text: `${by} hat bestätigt.` }],
        }));
      }
      settle(id);
    } else {
      throw new HttpError(404, "Unbekannte Aktion.");
    }

    json(res, 200, store.view(store.peek(id)));
  };

  const site = async (id: string, path: string, res: ServerResponse): Promise<void> => {
    const file = path || "index.html";
    const state = await store.get(id);
    if (!state?.site || !isSitePath(file) || !state.site.files.includes(file)) throw new HttpError(404, "Nicht gefunden.");
    const data = await store.storage.get(store.siteKey(id, file));
    if (!data) throw new HttpError(404, "Nicht gefunden.");
    res
      .writeHead(200, {
        "Content-Type": SITE_TYPES[extname(file)] ?? "application/octet-stream",
        "Content-Length": data.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        // Generated code never runs with the app's origin, even when opened outside the preview frame.
        "Content-Security-Policy": "sandbox allow-scripts allow-forms; default-src 'self' 'unsafe-inline' data:",
      })
      .end(data);
  };

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      return false;
    }
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const isApi = parts[0] === "api" && parts[1] === "projects";
    const isSite = parts[0] === "sites";
    if (!isApi && !isSite) return false;

    const run = async (): Promise<void> => {
      if (isSite) {
        const id = parts[1] ?? "";
        if (req.method !== "GET" || !isProjectId(id)) throw new HttpError(404, "Nicht gefunden.");
        await site(id, parts.slice(2).join("/"), res);
        return;
      }
      const id = parts[2] ?? "";
      const action = parts[3] ?? "";
      if (!isProjectId(id) || parts.length !== 4) throw new HttpError(404, "Nicht gefunden.");
      if (req.method === "GET" && action === "stream") await stream(id, url, req, res);
      else if (req.method === "GET" && action === "state") json(res, 200, store.view(await loaded(id)));
      else if (req.method === "GET" && action === "brain") {
        await loaded(id);
        json(res, 200, await store.readBrain(id));
      } else if (req.method === "POST") await post(id, action, req, res);
      else throw new HttpError(405, "Methode nicht erlaubt.");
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
