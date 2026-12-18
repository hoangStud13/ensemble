import type { WebSocket } from "ws";
import type { PeerInfo, ServerMessage } from "../../../shared/protocol";
import { config } from "../config/env";

// One color and name per slot, so the five people in a room never share a color.
const SLOT_STYLES = [
  { name: "Gast 1", color: "#e5484d" },
  { name: "Gast 2", color: "#3e63dd" },
  { name: "Gast 3", color: "#30a46c" },
  { name: "Gast 4", color: "#f76b15" },
  { name: "Gast 5", color: "#8e4ec6" },
  { name: "Gast 6", color: "#12a594" },
  { name: "Gast 7", color: "#d6409f" },
  { name: "Gast 8", color: "#ffb224" },
];

export interface Client {
  ws: WebSocket;
  peer: PeerInfo;
  alive: boolean;
  lastCursorAt: number;
}

let nextId = 1;

export class Room {
  private readonly slots: (Client | null)[];

  constructor(public readonly id: string, capacity: number) {
    this.slots = new Array(capacity).fill(null);
  }

  get size(): number {
    return this.slots.reduce((n, c) => (c ? n + 1 : n), 0);
  }

  get capacity(): number {
    return this.slots.length;
  }

  /** Returns the new client, or null when the room is full. */
  join(ws: WebSocket): Client | null {
    const slot = this.slots.indexOf(null);
    if (slot === -1) return null;

    const style = SLOT_STYLES[slot % SLOT_STYLES.length];
    const client: Client = {
      ws,
      peer: { id: String(nextId++), name: style.name, color: style.color, x: null, y: null },
      alive: true,
      lastCursorAt: 0,
    };
    this.slots[slot] = client;

    send(client, {
      t: "welcome",
      self: client.peer,
      peers: this.clients().filter((c) => c !== client).map((c) => c.peer),
      max: this.capacity,
    });
    this.broadcast({ t: "join", peer: client.peer }, client);
    return client;
  }

  leave(client: Client): void {
    const slot = this.slots.indexOf(client);
    if (slot === -1) return;
    this.slots[slot] = null;
    this.broadcast({ t: "leave", id: client.peer.id });
  }

  moveCursor(client: Client, x: number, y: number): void {
    const now = Date.now();
    if (now - client.lastCursorAt < config.minCursorIntervalMs) return;
    client.lastCursorAt = now;
    client.peer.x = x;
    client.peer.y = y;
    this.broadcast({ t: "c", id: client.peer.id, x, y }, client, true);
  }

  hideCursor(client: Client): void {
    client.peer.x = null;
    client.peer.y = null;
    this.broadcast({ t: "hide", id: client.peer.id }, client);
  }

  clients(): Client[] {
    return this.slots.filter((c): c is Client => c !== null);
  }

  /** Serializes once and sends to everyone except `except`. */
  private broadcast(msg: ServerMessage, except?: Client, lossy = false): void {
    const data = JSON.stringify(msg);
    for (const c of this.slots) {
      if (!c || c === except || c.ws.readyState !== c.ws.OPEN) continue;
      if (lossy && c.ws.bufferedAmount > config.maxBufferedBytes) continue;
      c.ws.send(data);
    }
  }
}

export function send(client: Client, msg: ServerMessage): void {
  if (client.ws.readyState === client.ws.OPEN) client.ws.send(JSON.stringify(msg));
}

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly capacity: number) {}

  get(id: string): Room {
    let room = this.rooms.get(id);
    if (!room) {
      room = new Room(id, this.capacity);
      this.rooms.set(id, room);
    }
    return room;
  }

  /** Drops the room once its last client has left. */
  release(room: Room): void {
    if (room.size === 0) this.rooms.delete(room.id);
  }
}
