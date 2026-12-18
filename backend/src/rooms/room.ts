import type { WebSocket } from "ws";
import type { CommentInfo, PeerInfo, ServerMessage, View } from "../../../shared/protocol";
import { config } from "../config/env";

// One color per slot, so the people in a room never share a color.
const SLOT_COLORS = ["#f76b15", "#3e63dd", "#30a46c", "#d6409f", "#8e4ec6", "#12a594", "#e5484d", "#ffb224"];

/** Comments are kept in memory per room, newest last; the oldest drop out beyond this. */
const MAX_COMMENTS = 200;

export interface Client {
  ws: WebSocket;
  peer: PeerInfo;
  alive: boolean;
  lastCursorAt: number;
  lastCommentAt: number;
}

let nextId = 1;

export class Room {
  private readonly slots: (Client | null)[];
  private readonly comments: CommentInfo[] = [];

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
  join(ws: WebSocket, name: string | null): Client | null {
    const slot = this.slots.indexOf(null);
    if (slot === -1) return null;

    const client: Client = {
      ws,
      peer: {
        id: String(nextId++),
        name: name ?? `Gast ${slot + 1}`,
        color: SLOT_COLORS[slot % SLOT_COLORS.length],
        x: null,
        y: null,
        view: "frontend",
        area: null,
      },
      alive: true,
      lastCursorAt: 0,
      lastCommentAt: 0,
    };
    this.slots[slot] = client;

    send(client, {
      t: "welcome",
      self: client.peer,
      peers: this.clients().filter((c) => c !== client).map((c) => c.peer),
      comments: this.comments,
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

  focus(client: Client, view: View, area: string | null): void {
    if (client.peer.view === view && client.peer.area === area) return;
    client.peer.view = view;
    client.peer.area = area;
    this.broadcast({ t: "focus", id: client.peer.id, view, area }, client);
  }

  addComment(client: Client, view: View, area: string, text: string): void {
    const now = Date.now();
    if (now - client.lastCommentAt < config.minCommentIntervalMs) return;
    client.lastCommentAt = now;

    const comment: CommentInfo = {
      id: `${client.peer.id}-${now}`,
      view,
      area,
      authorId: client.peer.id,
      authorName: client.peer.name,
      color: client.peer.color,
      text,
      at: now,
    };
    this.comments.push(comment);
    if (this.comments.length > MAX_COMMENTS) this.comments.shift();
    // The author gets it too: that is the confirmation it was stored.
    this.broadcast({ t: "comment", comment });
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

  /** Drops the room once its last client has left; its comments go with it. */
  release(room: Room): void {
    if (room.size === 0) this.rooms.delete(room.id);
  }
}
