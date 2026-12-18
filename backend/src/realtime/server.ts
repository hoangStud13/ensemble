import { WebSocketServer } from "ws";
import type { ClientMessage } from "../../../shared/protocol";
import { config } from "../config/env";
import { RoomRegistry, type Client } from "../rooms/room";

export const CLOSE_ROOM_FULL = 4001;

const ROOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;

function roomIdFrom(url: string | undefined): string {
  const room = new URL(url ?? "/", "http://localhost").searchParams.get("room");
  return room && ROOM_ID.test(room) ? room : "lobby";
}

function parse(raw: unknown): ClientMessage | null {
  try {
    const msg = JSON.parse(String(raw));
    if (msg?.t === "hide") return { t: "hide" };
    if (msg?.t === "c" && Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      return { t: "c", x: clamp(msg.x), y: clamp(msg.y) };
    }
  } catch {
    // ignore malformed input
  }
  return null;
}

export function startRealtimeServer(): WebSocketServer {
  const rooms = new RoomRegistry(config.maxUsersPerRoom);
  const clients = new Set<Client>();

  // Small max payload: clients only ever send tiny cursor messages.
  // No per-message compression: it costs latency and these messages are a few bytes.
  const wss = new WebSocketServer({ port: config.port, maxPayload: 1024, perMessageDeflate: false });

  wss.on("connection", (ws, req) => {
    const room = rooms.get(roomIdFrom(req.url));
    const client = room.join(ws);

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
      if (msg?.t === "c") room.moveCursor(client, msg.x, msg.y);
      else if (msg?.t === "hide") room.hideCursor(client);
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
  wss.on("listening", () =>
    console.log(`Realtime server on ws://localhost:${config.port} (max ${config.maxUsersPerRoom} per room)`),
  );

  return wss;
}
