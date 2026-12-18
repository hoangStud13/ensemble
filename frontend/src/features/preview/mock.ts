// The backend view of the preview: a fixed example architecture, the same for every project.
// It is an illustration only and is labelled as such in the UI; nothing here is live or project data.

export type NodeIcon = "browser" | "socket" | "rooms" | "broadcast" | "ai" | "sync" | "storage";

export interface FlowNode {
  id: string;
  label: string;
  sub: string;
  subMono?: boolean;
  icon: NodeIcon;
  left: number;
  top: number;
  /** planned: drawn dashed, as a later step of the example */
  state?: "planned";
}

export const FLOW = { width: 1056, height: 500, title: "Beispiel-Architektur", subtitle: "Feste Illustration eines Echtzeit-Backends, nicht aus diesem Projekt erzeugt" };

export const FLOW_NODES: FlowNode[] = [
  { id: "browser", label: "Browser", sub: "Trigger · bis 5 Personen", icon: "browser", left: 48, top: 120 },
  { id: "socket", label: "WebSocket", sub: "/ws · nginx", subMono: true, icon: "socket", left: 304, top: 120 },
  { id: "rooms", label: "Rooms", sub: "max. 5 pro Raum", icon: "rooms", left: 560, top: 120 },
  { id: "broadcast", label: "Broadcast", sub: "Cursor an alle, ~30 Hz", icon: "broadcast", left: 816, top: 120 },
  { id: "ai", label: "AI-Agent", sub: "liest Board, antwortet", icon: "ai", left: 304, top: 360 },
  { id: "sync", label: "Yjs Board-Sync", sub: "geplant", icon: "sync", left: 560, top: 360, state: "planned" },
  { id: "storage", label: "S3-Snapshots", sub: "geplant", icon: "storage", left: 816, top: 360, state: "planned" },
];

export interface FlowEdge {
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: "live" | "planned" | "ai";
}

export const FLOW_EDGES: FlowEdge[] = [
  { label: "Von Browser zu WebSocket", x1: 240, y1: 156, x2: 299, y2: 156, kind: "live" },
  { label: "Von WebSocket zu Rooms", x1: 496, y1: 156, x2: 555, y2: 156, kind: "live" },
  { label: "Von Rooms zu Broadcast", x1: 752, y1: 156, x2: 811, y2: 156, kind: "live" },
  { label: "Von Rooms zu Yjs Board-Sync, bei Board-Änderungen", x1: 656, y1: 192, x2: 656, y2: 355, kind: "planned" },
  { label: "Von Yjs Board-Sync zu S3-Snapshots", x1: 752, y1: 396, x2: 811, y2: 396, kind: "planned" },
  { label: "Von Yjs Board-Sync zum AI-Agent", x1: 560, y1: 396, x2: 501, y2: 396, kind: "planned" },
  { label: "Vom AI-Agent zurück zum WebSocket, mit der AI-Antwort", x1: 400, y1: 360, x2: 400, y2: 197, kind: "ai" },
];

export const FLOW_EDGE_LABELS = [
  { text: "Board-Änderungen", left: 668, top: 268, width: 128, ai: false },
  { text: "AI-Antwort", left: 412, top: 268, width: 80, ai: true },
];
