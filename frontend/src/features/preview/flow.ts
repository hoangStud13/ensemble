// Backend view of the preview: how a reservation travels through the Bistro Wien booking rule.
// Limits come from rule.ts, so the diagram always shows the rule the preview runs.
import type { IconName } from "../../components/icons";
import { translate as t } from "../../lib/i18n";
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
export const FLOW_W = 1040;
export const FLOW_H = 400;

const ROW_MID = 164;
const COL = [32, 288, 544, 800];

/** The nodes with their texts in the active language; call it while rendering. */
export function flowNodes(): FlowNode[] {
  return [
    {
      id: "form",
      label: t("Reservierungsformular"),
      sub: t("Trigger: bistro-wien.at"),
      icon: "drafts",
      left: COL[0]!,
      top: ROW_MID,
      details: [
        [t("Auslöser"), t("Gast schickt das Formular ab")],
        [t("Felder"), t("Datum, Uhrzeit, Gäste, Name")],
      ],
    },
    {
      id: "validate",
      label: t("Eingaben prüfen"),
      sub: t("Pflichtfelder, 1–20 Gäste"),
      icon: "check_circle",
      left: COL[1]!,
      top: ROW_MID,
      details: [
        [t("Pflicht"), t("Datum, Uhrzeit, Name")],
        [t("Gäste"), t("1 bis 20")],
      ],
    },
    {
      id: "rule",
      label: t("Buchungsregel"),
      sub: "rule.ts, bookingMode()",
      icon: "account_tree",
      left: COL[2]!,
      top: ROW_MID,
      details: [
        [t("Datei"), "src/booking/rule.ts"],
        [t("Direkt"), t("{a}–{b} Gäste", { a: 1, b: DIRECT_MAX })],
        [t("Anfrage"), t("{a}–{b} Gäste", { a: DIRECT_MAX + 1, b: REQUEST_MAX })],
        [t("Telefon"), t("ab {n} Gästen", { n: REQUEST_MAX + 1 })],
      ],
    },
    {
      id: "direct",
      label: t("Direkt buchen"),
      sub: t("{a}–{b} Gäste, sofort bestätigt", { a: 1, b: DIRECT_MAX }),
      icon: "calendar_month",
      left: COL[3]!,
      top: ROW_MID - 120,
      details: [
        [t("Gäste"), `1–${DIRECT_MAX}`],
        [t("Ergebnis"), t("Reservierung sofort bestätigt")],
      ],
    },
    {
      id: "request",
      label: t("Anfrage senden"),
      sub: t("{a}–{b} Gäste, Antwort in 24 h", { a: DIRECT_MAX + 1, b: REQUEST_MAX }),
      icon: "attach_email",
      left: COL[3]!,
      top: ROW_MID,
      details: [
        [t("Gäste"), `${DIRECT_MAX + 1}–${REQUEST_MAX}`],
        [t("Ergebnis"), t("Bistro prüft und meldet sich innerhalb von 24 Stunden")],
      ],
    },
    {
      id: "phone",
      label: t("Telefonnummer zeigen"),
      sub: t("ab {n} Gästen", { n: REQUEST_MAX + 1 }),
      icon: "ear_sound",
      left: COL[3]!,
      top: ROW_MID + 120,
      details: [
        [t("Gäste"), t("ab {n}", { n: REQUEST_MAX + 1 })],
        [t("Ergebnis"), t("Telefonnummer {phone} statt Formular", { phone: BISTRO_PHONE })],
      ],
    },
  ];
}

/** Geometry only (texts are in the language active at load time). */
export const FLOW_NODES = flowNodes();

/** Name of a node in the active language. */
export function nodeLabel(id: NodeId): string {
  return flowNodes().find((n) => n.id === id)?.label ?? id;
}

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
const BRANCH_X = right(node("rule")) + 24;

export const FLOW_EDGES: { x1: number; y1: number; x2: number; y2: number; head: boolean }[] = [
  {
    x1: right(node("form")),
    y1: mid(node("form")),
    x2: node("validate").left - 2,
    y2: mid(node("validate")),
    head: true,
  },
  {
    x1: right(node("validate")),
    y1: mid(node("validate")),
    x2: node("rule").left - 2,
    y2: mid(node("rule")),
    head: true,
  },
  // One to many: out of the rule, along a vertical line, into each result.
  { x1: right(node("rule")), y1: mid(node("rule")), x2: BRANCH_X, y2: mid(node("rule")), head: false },
  { x1: BRANCH_X, y1: mid(node("direct")), x2: BRANCH_X, y2: mid(node("phone")), head: false },
  { x1: BRANCH_X, y1: mid(node("direct")), x2: node("direct").left - 2, y2: mid(node("direct")), head: true },
  { x1: BRANCH_X, y1: mid(node("request")), x2: node("request").left - 2, y2: mid(node("request")), head: true },
  { x1: BRANCH_X, y1: mid(node("phone")), x2: node("phone").left - 2, y2: mid(node("phone")), head: true },
];
