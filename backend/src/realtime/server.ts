import type { Server as HttpServer } from "node:http";
import { WebSocketServer } from "ws";
import type { ClientMessage, View } from "../../../shared/protocol";
import { config } from "../config/env";
import { RoomRegistry, type Client } from "../rooms/room";

export const CLOSE_ROOM_FULL = 4001;

const ROOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const VIEWS = new Set<View>(["frontend", "backend"]);
/** Element and node ids, e.g. "guests" or "rule". */
const AREA_ID = /^[a-zA-Z0-9_-]{1,40}$/;

function connectionParams(url: string | undefined): { roomId: string; name: string | null } {
  const params = new URL(url ?? "/", "http://localhost").searchParams;
  const room = params.get("room");
  // Display name only: rendered as text by the clients, so length and whitespace are all we limit.
  const name = params.get("name")?.replace(/\s+/g, " ").trim().slice(0, 40) || null;
  return { roomId: room && ROOM_ID.test(room) ? room : "lobby", name };
}

function parse(raw: unknown): ClientMessage | null {
  try {
    const msg = JSON.parse(String(raw));
    switch (msg?.t) {
      case "hide":
        return { t: "hide" };
      case "c":
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return null;
        // Positions are relative to the stage; a little outside it is fine (pointer next to the page).
        return { t: "c", x: clamp(msg.x, -1, 2), y: clamp(msg.y, -1, 2) };
      case "focus":
        if (!VIEWS.has(msg.view)) return null;
        if (msg.area !== null && !(typeof msg.area === "string" && AREA_ID.test(msg.area))) return null;
        return { t: "focus", view: msg.view, area: msg.area };
      case "comment": {
        if (!VIEWS.has(msg.view) || typeof msg.area !== "string" || !AREA_ID.test(msg.area)) return null;
        const text = typeof msg.text === "string" ? msg.text.trim().slice(0, config.maxCommentLength) : "";
        return text ? { t: "comment", view: msg.view, area: msg.area, text } : null;
      }
    }
  } catch {
    // ignore malformed input
  }
  return null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Attaches the realtime endpoint to `server` at `/ws`. */
export function attachRealtime(server: HttpServer): WebSocketServer {
  const rooms = new RoomRegistry(config.maxUsersPerRoom);
  const clients = new Set<Client>();

  // Small max payload: clients send cursor positions and short comments only.
  // No per-message compression: it costs latency and these messages are a few bytes.
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096, perMessageDeflate: false });

  wss.on("connection", (ws, req) => {
    const { roomId, name } = connectionParams(req.url);
    const room = rooms.get(roomId);
    const client = room.join(ws, name);

    if (!client) {
      ws.send(JSON.stringify({ t: "full", max: room.capacity }));
      ws.close(CLOSE_ROOM_FULL, "room full");
      rooms.release(room);
      return;
    }

    clients.add(client);
    console.log(`[${room.id}] ${client.peer.name} joined (${room.size}/${room.capacity})`);

    ws.on("pong", () => {
      client.alive = true;
    });

    ws.on("message", (raw) => {
      const msg = parse(raw);
      if (!msg) return;
      if (msg.t === "c") room.moveCursor(client, msg.x, msg.y);
      else if (msg.t === "hide") room.hideCursor(client);
      else if (msg.t === "focus") room.focus(client, msg.view, msg.area);
      else if (msg.t === "comment") room.addComment(client, msg.view, msg.area, msg.text);
    });

    ws.on("close", () => {
      clients.delete(client);
      room.leave(client);
      rooms.release(room);
      console.log(`[${room.id}] ${client.peer.name} left (${room.size}/${room.capacity})`);
    });

    ws.on("error", (err) => console.error(`[${room.id}] socket error:`, err.message));
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      client.ws.ping();
    }
  }, config.heartbeatMs);

  wss.on("close", () => clearInterval(heartbeat));

  return wss;
}
