// Shared wire protocol between backend and frontend.
// Types only: every import of this file must be `import type`, so nothing ends up in a bundle.
// Keys are kept short because cursor messages are sent up to ~30x per second per user.

/** Which part of the preview someone is looking at. */
export type View = "frontend" | "backend";

/** Cursor positions are normalized to the sender's stage (the previewed page or the flow diagram). */
export interface PeerInfo {
  id: string;
  name: string;
  color: string;
  /** null while the peer's pointer is outside the canvas */
  x: number | null;
  y: number | null;
  view: View;
  /** Element or node the peer last pointed at, e.g. "guests" or "rule". */
  area: string | null;
}

export interface CommentInfo {
  id: string;
  view: View;
  area: string;
  authorId: string;
  authorName: string;
  color: string;
  text: string;
  at: number;
}

export type ClientMessage =
  | { t: "c"; x: number; y: number } // cursor moved
  | { t: "hide" } // pointer left the canvas
  | { t: "focus"; view: View; area: string | null } // switched view or pointed at another element
  | { t: "comment"; view: View; area: string; text: string };

export type ServerMessage =
  | { t: "welcome"; self: PeerInfo; peers: PeerInfo[]; comments: CommentInfo[]; max: number }
  | { t: "join"; peer: PeerInfo }
  | { t: "leave"; id: string }
  | { t: "c"; id: string; x: number; y: number }
  | { t: "hide"; id: string }
  | { t: "focus"; id: string; view: View; area: string | null }
  | { t: "comment"; comment: CommentInfo }
  | { t: "full"; max: number };
