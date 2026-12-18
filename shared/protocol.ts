// Shared wire protocol between backend and frontend.
// Types only: every import of this file must be `import type`, so nothing ends up in a bundle.
// Keys are kept short because cursor messages are sent up to ~30x per second per user.

/** Cursor positions are normalized to 0..1 of the sender's viewport. */
export interface PeerInfo {
  id: string;
  name: string;
  color: string;
  /** null while the peer's pointer is outside the page */
  x: number | null;
  y: number | null;
}

export type ClientMessage =
  | { t: "c"; x: number; y: number } // cursor moved
  | { t: "hide" }; // pointer left the page

export type ServerMessage =
  | { t: "welcome"; self: PeerInfo; peers: PeerInfo[]; max: number }
  | { t: "join"; peer: PeerInfo }
  | { t: "leave"; id: string }
  | { t: "c"; id: string; x: number; y: number }
  | { t: "hide"; id: string }
  | { t: "full"; max: number };
