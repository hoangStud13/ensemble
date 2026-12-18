// Office floor plan in tile coordinates (1 tile = TILE * scale px). Pure: same agents → same plan.
// Actors stand on "spots" (feet position). Walking uses Manhattan routes: spot → its aisle row → its lane
// column → the main corridor → the target lane → target aisle → target spot, so nobody walks through desks.
import type { FurnitureKind } from "./furniture";
import type { BuildAgent, BuildRole as Role } from "../../../../shared/build";

export const HUMAN = "human";
/** Actor id of a team colleague (not me) in the office. */
export const colleagueActor = (memberId: string) => `m:${memberId}`;

export type Pt = [x: number, y: number];
export type Dir = "down" | "up" | "left" | "right";

export interface Spot {
  /** feet position in tiles */
  pt: Pt;
  /** free row reachable straight up/down from pt */
  aisleY: number;
  /** free column that connects the aisle row with the corridor */
  laneX: number;
  /** pose and facing when standing here */
  pose: "idle" | "sit" | "type";
  facing: Dir;
}

export interface Piece {
  key: string;
  kind: FurnitureKind;
  /** top-left corner in tiles */
  x: number;
  y: number;
  /** desk owner: agent id or HUMAN */
  owner?: string;
}

export interface Zone {
  key: string;
  label: string;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OfficeLayout {
  w: number;
  h: number;
  /** height of the wall strip in tiles */
  wall: number;
  corridorY: number;
  pieces: Piece[];
  zones: Zone[];
  /** seat at the own desk per participant (agent id or HUMAN) */
  seats: Map<string, Spot>;
  /** where a visitor stands to talk to the owner of a desk */
  visits: Map<string, Spot>;
  /** places where idle agents hang out */
  idle: Spot[];
  whiteboard: Piece;
}

const WALL = 1.5;
const CORRIDOR = 5.4;
/** horizontal distance between two desks in a zone */
const PITCH = 2.5;
/** vertical distance between two desk rows */
const ROW = 3;
const COLS = 2;
const LOW_TOP = 6.6;

const LOW_ZONES: { role: Role; label: string }[] = [
  { role: "frontend", label: "Frontend" },
  { role: "backend", label: "Backend" },
  { role: "qa", label: "QA-Labor" },
];

/** A desk with its chair below; the owner sits on the chair facing the monitor. */
function workstation(pieces: Piece[], owner: string, x: number, y: number, aisleY: number, laneX: number) {
  pieces.push({ key: `desk-${owner}`, kind: "desk", x, y, owner });
  pieces.push({ key: `chair-${owner}`, kind: "chair", x: x + 0.5, y: y + 0.85 });
  const seat: Spot = { pt: [x + 1, y + 1.75], aisleY, laneX, pose: "type", facing: "up" };
  // visitors stand to the right of the chair, turned towards the owner
  const visit: Spot = { pt: [x + 2.1, y + 1.95], aisleY, laneX, pose: "idle", facing: "left" };
  return { seat, visit };
}

/**
 * `humans`: actor ids of the people at the Team desks (HUMAN = me first, then colleagues), one desk each.
 */
export function officeLayout(agents: Pick<BuildAgent, "id" | "role">[], roleColor: Record<Role, string>, humans: string[] = [HUMAN]): OfficeLayout {
  const pieces: Piece[] = [];
  const zones: Zone[] = [];
  const seats = new Map<string, Spot>();
  const visits = new Map<string, Spot>();
  const byRole = (r: Role) => agents.filter((a) => a.role === r);

  // ---- lower half: one zone per role, COLS desks per row, as many rows as needed ----
  const rows = Math.max(1, ...LOW_ZONES.map((z) => Math.ceil(byRole(z.role).length / COLS)));
  const zoneW = 1 + PITCH * COLS;
  LOW_ZONES.forEach((z, zi) => {
    const x0 = 1 + zi * zoneW;
    zones.push({ key: z.role, label: z.label, color: roleColor[z.role], x: x0 + 0.15, y: LOW_TOP - 0.45, w: zoneW - 0.3, h: rows * ROW + 1.05 });
    byRole(z.role).forEach((a, i) => {
      const c = i % COLS;
      const r = Math.floor(i / COLS);
      const y = LOW_TOP + r * ROW;
      const { seat, visit } = workstation(pieces, a.id, x0 + 0.75 + c * PITCH, y, y + 2.5, x0 + 0.35);
      seats.set(a.id, seat);
      visits.set(a.id, visit);
    });
  });
  const lowW = 1 + LOW_ZONES.length * zoneW + 0.5;

  // ---- upper half: PM office under the whiteboard, then the Team desk ----
  const pms = byRole("pm");
  const whiteboard: Piece = { key: "whiteboard", kind: "whiteboard", x: 1.5, y: 0.1 };
  pieces.push(whiteboard);
  let x = 1;
  pms.forEach((a) => {
    const { seat, visit } = workstation(pieces, a.id, x, 1.75, CORRIDOR, x + 1);
    seats.set(a.id, { ...seat, laneX: seat.pt[0] });
    visits.set(a.id, { ...visit, laneX: visit.pt[0] });
    x += PITCH;
  });
  zones.push({ key: "pm", label: "PM", color: roleColor.pm, x: 0.4, y: WALL + 0.05, w: Math.max(PITCH, x - 0.4), h: CORRIDOR - WALL - 0.55 });
  x += 0.5;
  const teamX = x;
  humans.forEach((h, i) => {
    const hx = teamX + i * PITCH;
    const { seat, visit } = workstation(pieces, h, hx, 1.75, CORRIDOR, hx + 1);
    seats.set(h, { ...seat, laneX: seat.pt[0] });
    visits.set(h, { ...visit, laneX: visit.pt[0] });
  });
  const teamW = 2.7 + (humans.length - 1) * PITCH;
  zones.push({ key: "team", label: "Team", color: "#1d1d1b", x: teamX - 0.35, y: WALL + 0.05, w: teamW, h: CORRIDOR - WALL - 0.55 });
  x = teamX + teamW - 0.35;
  pieces.push({ key: "shelf", kind: "shelf", x: x + 0.65, y: 0.1 });
  pieces.push({ key: "printer", kind: "printer", x: x + 0.65, y: 1.55 });

  // ---- meeting table and coffee corner fill the rest of the top row ----
  const w = Math.max(20, Math.ceil(lowW), Math.ceil(x + 12.65));
  const mx = x + 2.65;
  pieces.push({ key: "meeting", kind: "meeting", x: mx, y: 2.2 });
  const cx = w - 6;
  pieces.push({ key: "plant-1", kind: "plant", x: cx, y: 1.35 });
  pieces.push({ key: "coffee", kind: "coffee", x: cx + 1, y: 1.35 });
  pieces.push({ key: "water", kind: "water", x: cx + 2, y: 1.35 });
  pieces.push({ key: "sofa", kind: "sofa", x: w - 2.4, y: 1.6 });
  pieces.push({ key: "plant-2", kind: "plant", x: w - 1.1, y: 3.6 });
  pieces.push({ key: "plant-3", kind: "plant", x: 0.1, y: LOW_TOP + rows * ROW - 1.2 });
  zones.push({ key: "coffee", label: "Kaffeeecke", color: "#a0703c", x: cx - 0.4, y: WALL + 0.05, w: w - cx + 0.2, h: CORRIDOR - WALL - 0.55 });

  const spot = (px: number, py: number, pose: Spot["pose"], facing: Dir): Spot => ({ pt: [px, py], aisleY: CORRIDOR, laneX: px, pose, facing });
  const idle: Spot[] = [
    spot(cx + 1.5, 2.95, "idle", "up"), // at the coffee machine
    spot(w - 1.9, 2.35, "sit", "down"), // sofa
    spot(cx + 2.5, 2.95, "idle", "up"), // water cooler
    spot(w - 0.9, 2.35, "sit", "down"), // sofa, second seat
    spot(mx - 0.45, 3.65, "idle", "right"), // meeting table, left end
    spot(cx + 0.5, 3.1, "idle", "left"), // next to the plant
    spot(mx + 3.45, 3.65, "idle", "left"), // meeting table, right end
    spot(mx + 1.5, 4.75, "idle", "up"), // meeting table, front
    spot(w - 2.1, 4.6, "idle", "right"), // by the big plant
    spot(cx + 3.6, 4.4, "idle", "left"),
  ];

  return { w, h: LOW_TOP + rows * ROW + 1.3, wall: WALL, corridorY: CORRIDOR, pieces, zones, seats, visits, idle, whiteboard };
}

/** Axis-aligned route between two spots (list of points after `from`). */
export function route(l: OfficeLayout, from: Spot, to: Spot): Pt[] {
  const C = l.corridorY;
  const sameAisle = from.aisleY === to.aisleY && from.laneX === to.laneX;
  const pts: Pt[] = sameAisle
    ? [from.pt, [from.pt[0], from.aisleY], [to.pt[0], to.aisleY], to.pt]
    : [
        from.pt,
        [from.pt[0], from.aisleY],
        [from.laneX, from.aisleY],
        [from.laneX, C],
        [to.laneX, C],
        [to.laneX, to.aisleY],
        [to.pt[0], to.aisleY],
        to.pt,
      ];
  const out: Pt[] = [];
  let prev = from.pt;
  for (const p of pts.slice(1)) {
    if (p[0] === prev[0] && p[1] === prev[1]) continue;
    // drop the middle point of three collinear ones
    const last = out[out.length - 1];
    const before = out.length > 1 ? out[out.length - 2]! : from.pt;
    if (last && ((before[0] === last[0] && last[0] === p[0]) || (before[1] === last[1] && last[1] === p[1]))) out.pop();
    out.push(p);
    prev = p;
  }
  return out;
}
