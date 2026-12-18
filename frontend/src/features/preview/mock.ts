// Mock data for the backend view of the preview, taken one to one from the workspace design.
// The frontend view is live (see lib/build.tsx); the backend view always shows this flow.

export type PersonId = "lena" | "max" | "aylin" | "jonas" | "me";

export interface Person {
  id: PersonId;
  name: string;
  initials: string;
  color: string;
  /** Text colour on top of `color` */
  ink: string;
}

export const PEOPLE: Record<PersonId, Person> = {
  lena: { id: "lena", name: "Lena", initials: "L", color: "#F76B15", ink: "#18181B" },
  max: { id: "max", name: "Max", initials: "M", color: "#3E63DD", ink: "#fff" },
  aylin: { id: "aylin", name: "Aylin", initials: "A", color: "#30A46C", ink: "#18181B" },
  jonas: { id: "jonas", name: "Jonas", initials: "J", color: "#D6409F", ink: "#18181B" },
  me: { id: "me", name: "Du", initials: "Du", color: "#8E4EC6", ink: "#fff" },
};

export const ONLINE: PersonId[] = ["lena", "max", "aylin", "jonas", "me"];
export const ROOM_MAX = 5;

export interface Comment {
  id: string;
  who: PersonId;
  time: string;
  text: string;
}

export interface AiMessage {
  id: string;
  from: "me" | "ai";
  text: string;
}

/** What the side panel needs for one view. */
export interface PanelData {
  comments: Comment[];
  commentPlaceholder: string;
  aiMessages: AiMessage[];
  /** Mocked answer to every question */
  aiReply: string;
  aiPlaceholder: string;
  context: { label: string; mono?: boolean }[];
}

// ---------- Backend ----------

export type NodeIcon = "browser" | "socket" | "rooms" | "broadcast" | "ai" | "sync" | "storage";

export interface FlowNode {
  id: string;
  label: string;
  sub: string;
  subMono?: boolean;
  icon: NodeIcon;
  left: number;
  top: number;
  /** selected: someone has it open, agent: the AI works here, planned: not built yet */
  state?: "selected" | "agent" | "planned";
}

export const FLOW = { width: 1056, height: 500, title: "Echtzeit-Backend", subtitle: "Live-Cursor heute, Board-Sync und AI als Nächstes" };

export const FLOW_NODES: FlowNode[] = [
  { id: "browser", label: "Browser", sub: "Trigger · bis 5 Personen", icon: "browser", left: 48, top: 120 },
  { id: "socket", label: "WebSocket", sub: "/ws · nginx", subMono: true, icon: "socket", left: 304, top: 120 },
  { id: "rooms", label: "Rooms", sub: "max. 5 pro Raum", icon: "rooms", left: 560, top: 120, state: "selected" },
  { id: "broadcast", label: "Broadcast", sub: "Cursor an alle, ~30 Hz", icon: "broadcast", left: 816, top: 120 },
  { id: "ai", label: "AI-Agent", sub: "liest Board, antwortet", icon: "ai", left: 304, top: 360, state: "agent" },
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

/** Name tags above the nodes people work on. */
export const FLOW_TAGS: { who: PersonId; text: string; left: number; top: number }[] = [
  { who: "max", text: "Max · room.ts", left: 560, top: 92 },
  { who: "aylin", text: "Aylin", left: 304, top: 332 },
];

export const FLOW_PIN = { who: "jonas" as PersonId, count: 2, left: 738, top: 346, label: "Kommentar-Thread am Yjs Board-Sync, 2 Beiträge" };

export const FLOW_CURSORS: { who: PersonId; left: number; top: number }[] = [
  { who: "max", left: 700, top: 150 },
  { who: "aylin", left: 452, top: 404 },
];

export const ACTIVITY: { id: string; who: string; deploy?: boolean; before?: string; mono?: string; text: string }[] = [
  { id: "1", who: "Max", before: "hat", mono: "room.ts", text: "geändert · vor 2 Min" },
  { id: "2", who: "Aylin", text: "hat den AI-Agent mit WebSocket verbunden · vor 6 Min" },
  { id: "3", who: "Deploy", deploy: true, text: "main → Elastic Beanstalk erfolgreich · vor 12 Min" },
];

export const BRANCH_STATUS = "main · live auf AWS";

export const NODE_SELECTION = {
  title: "Rooms",
  file: "backend/src/rooms/room.ts",
  details: [
    ["Max. Personen", "5 pro Raum"],
    ["Heartbeat", "15 s"],
    ["Läuft auf", "EB · eu-north-1"],
  ] as [string, string][],
};

export const BACKEND_TEAM: { who: PersonId; where: string; open?: "frontend" }[] = [
  { who: "max", where: "Rooms · Zeile 42" },
  { who: "aylin", where: "AI-Agent" },
  { who: "lena", where: "Frontend · Hero →", open: "frontend" },
  { who: "jonas", where: "Frontend · Checkout →", open: "frontend" },
];

export const BACKEND_PANEL: PanelData = {
  comments: [
    { id: "c1", who: "aylin", time: "vor 8 Min", text: "Können wir das Limit pro Raum über eine Umgebungsvariable setzen?" },
    { id: "c2", who: "max", time: "vor 5 Min", text: "Geht schon: MAX_USERS_PER_ROOM. Ich dokumentiere es noch." },
  ],
  commentPlaceholder: "Kommentar zum Node",
  aiMessages: [
    {
      id: "a1",
      from: "ai",
      text: "Rooms hält den Raum-Status nur im Arbeitsspeicher.\nFür mehr als eine Instanz braucht ihr Routing pro Raum.\nSoll ich dafür einen Plan als Kommentar anlegen?",
    },
  ],
  aiReply: "Ich schaue mir room.ts an und hänge meinen Vorschlag als Kommentar an den Node. Max sieht ihn sofort.",
  aiPlaceholder: "Frag die AI zu diesem Node",
  context: [{ label: "# Rooms" }, { label: "room.ts", mono: true }, { label: "2 Kommentare" }],
};
