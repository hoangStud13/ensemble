// Backend view of the preview: how a reservation travels through the Bistro Wien booking rule.
// Limits come from rule.ts, so the diagram always shows the rule the preview runs.
import type { IconName } from "../../components/icons";
import type { Role } from "../../lib/types";
import { BISTRO_PHONE, DIRECT_MAX, REQUEST_MAX } from "./rule";

export type NodeId = "form" | "validate" | "rule" | "direct" | "request" | "phone";

export interface FlowNode {
  id: NodeId;
  label: string;
  sub: string;
  icon: IconName;
  /** Position in the diagram, px */
  left: number;
  top: number;
  /** Shown in the side panel */
  details: [string, string][];
}

export const NODE_W = 208;
export const NODE_H = 72;
export const FLOW_W = 1080;
export const FLOW_H = 480;

const ROW_MID = 236;
const COL = [40, 304, 568, 832];

export const FLOW_NODES: FlowNode[] = [
  {
    id: "form",
    label: "Reservierungsformular",
    sub: "Trigger · bistro-wien.at",
    icon: "drafts",
    left: COL[0]!,
    top: ROW_MID,
    details: [
      ["Auslöser", "Gast schickt das Formular ab"],
      ["Felder", "Datum, Uhrzeit, Gäste, Name"],
    ],
  },
  {
    id: "validate",
    label: "Eingaben prüfen",
    sub: "Pflichtfelder, 1–20 Gäste",
    icon: "check_circle",
    left: COL[1]!,
    top: ROW_MID,
    details: [
      ["Pflicht", "Datum, Uhrzeit, Name"],
      ["Gäste", "1 bis 20"],
    ],
  },
  {
    id: "rule",
    label: "Buchungsregel",
    sub: "rule.ts · bookingMode()",
    icon: "account_tree",
    left: COL[2]!,
    top: ROW_MID,
    details: [
      ["Datei", "src/booking/rule.ts"],
      ["Direkt", `1–${DIRECT_MAX} Gäste`],
      ["Anfrage", `${DIRECT_MAX + 1}–${REQUEST_MAX} Gäste`],
      ["Telefon", `ab ${REQUEST_MAX + 1} Gästen`],
    ],
  },
  {
    id: "direct",
    label: "Direkt buchen",
    sub: `1–${DIRECT_MAX} Gäste · sofort bestätigt`,
    icon: "calendar_month",
    left: COL[3]!,
    top: ROW_MID - 120,
    details: [
      ["Gäste", `1–${DIRECT_MAX}`],
      ["Ergebnis", "Reservierung sofort bestätigt"],
    ],
  },
  {
    id: "request",
    label: "Anfrage senden",
    sub: `${DIRECT_MAX + 1}–${REQUEST_MAX} Gäste · Antwort in 24 h`,
    icon: "attach_email",
    left: COL[3]!,
    top: ROW_MID,
    details: [
      ["Gäste", `${DIRECT_MAX + 1}–${REQUEST_MAX}`],
      ["Ergebnis", "Bistro prüft und meldet sich innerhalb von 24 Stunden"],
    ],
  },
  {
    id: "phone",
    label: "Telefonnummer zeigen",
    sub: `ab ${REQUEST_MAX + 1} Gästen`,
    icon: "ear_sound",
    left: COL[3]!,
    top: ROW_MID + 120,
    details: [
      ["Gäste", `ab ${REQUEST_MAX + 1}`],
      ["Ergebnis", `Telefonnummer ${BISTRO_PHONE} statt Formular`],
    ],
  },
];

export const NODE_LABEL: Record<NodeId, string> = Object.fromEntries(FLOW_NODES.map((n) => [n.id, n.label])) as Record<
  NodeId,
  string
>;

/** Which node an agent of each role is working on in the backend view. */
export const ROLE_NODE: Partial<Record<Role, NodeId>> = {
  frontend: "form",
  backend: "rule",
  qa: "validate",
};

/** Straight segments between the nodes, in diagram px; `head` marks the ones that end in an arrow. */
const right = (n: FlowNode) => n.left + NODE_W;
const mid = (n: FlowNode) => n.top + NODE_H / 2;
const node = (id: NodeId) => FLOW_NODES.find((n) => n.id === id)!;
const BRANCH_X = right(node("rule")) + 28;

export const FLOW_EDGES: { x1: number; y1: number; x2: number; y2: number; head: boolean }[] = [
  { x1: right(node("form")), y1: mid(node("form")), x2: node("validate").left - 2, y2: mid(node("validate")), head: true },
  { x1: right(node("validate")), y1: mid(node("validate")), x2: node("rule").left - 2, y2: mid(node("rule")), head: true },
  // One to many: out of the rule, along a vertical line, into each result.
  { x1: right(node("rule")), y1: mid(node("rule")), x2: BRANCH_X, y2: mid(node("rule")), head: false },
  { x1: BRANCH_X, y1: mid(node("direct")), x2: BRANCH_X, y2: mid(node("phone")), head: false },
  { x1: BRANCH_X, y1: mid(node("direct")), x2: node("direct").left - 2, y2: mid(node("direct")), head: true },
  { x1: BRANCH_X, y1: mid(node("request")), x2: node("request").left - 2, y2: mid(node("request")), head: true },
  { x1: BRANCH_X, y1: mid(node("phone")), x2: node("phone").left - 2, y2: mid(node("phone")), head: true },
];
