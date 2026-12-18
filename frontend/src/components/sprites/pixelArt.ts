// Pixel art engine for the 16×24 chibi characters: pure data and functions, no React.
// A character is composed from string templates (head, hair, body) into a color grid,
// then outlined and merged into horizontal runs for cheap SVG rendering.
import type { Role } from "../../lib/types";

export const W = 16;
export const H = 24;

export type SpritePose = "idle" | "walk" | "sit" | "type";
export type SpriteFacing = "down" | "up" | "left" | "right";

/** One horizontal run of same-colored pixels. */
export interface Run {
  x: number;
  y: number;
  w: number;
  c: string;
}

/** Rendered sprite: runs shared by all frames plus per-frame runs, and an optional blink overlay. */
export interface SpriteFrames {
  base: Run[];
  frames: Run[][];
  blink: Run[];
}

type Grid = (string | null)[][];

// ---------------------------------------------------------------- random

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)]!;
}

/** Mix a #rrggbb color with white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  const r = mix(n >> 16), g = mix((n >> 8) & 255), b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// ---------------------------------------------------------------- look

const OUTLINE = "#2a1f2d";
const INK = "#231a26";
const WHITE = "#ffffff";
const FRAME = "#4a3434";
const LENS = "#dff0ff";

const SKINS = ["#ffe0c7", "#f6c9a2", "#e8b085", "#c98a5c", "#9a613c", "#6b4129"];
const HAIR_COLORS = ["#2b2230", "#4a2f22", "#7a4b2a", "#a8492a", "#e8b84f", "#d9782d", "#c9c4bd", "#3b3f6b"];
const FUN_HAIR = ["#e77fae", "#4fb7b0", "#8f6fe0"];
const TOPS = ["#f2a541", "#4fa3a5", "#e86f68", "#7bb662", "#f4d35e", "#5c7cfa", "#c86fc9", "#f1f1f1", "#3d405b"];
const PANTS = ["#3b5b92", "#2f3140", "#8a7356", "#4d5560", "#5a3e5d"];
const SHOES = ["#3a2a22", "#2c2c36", "#f3f3f3", "#b5452e"];
const HEADWEAR = ["#e5484d", "#2f9e6e", "#f2a541", "#3d405b", "#5c7cfa"];

const ROLE_COLORS: Record<Role, string> = { pm: "#6e56cf", frontend: "#0090ff", backend: "#e5484d", qa: "#30a46c" };

export const HAIR_STYLES = ["short", "spiky", "long", "ponytail", "bun", "afro", "bald", "bob"] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export interface Look {
  skin: string;
  hair: string;
  style: HairStyle;
  beard: boolean;
  eyes: "dot" | "round" | "lash";
  glasses: boolean;
  headwear: "none" | "cap" | "beanie" | "headphones";
  hat: string;
  top: string;
  pants: string;
  shoes: string;
  role?: Role;
}

export function lookOf(seed: number, role?: Role): Look {
  const r = rng(seed ^ 0x9e3779b9);
  const style = pick(r, HAIR_STYLES);
  const hair = r() < 0.12 ? pick(r, FUN_HAIR) : pick(r, HAIR_COLORS);
  const look: Look = {
    skin: pick(r, SKINS),
    hair,
    style,
    beard: style === "bald" || ((style === "short" || style === "spiky") && r() < 0.3),
    eyes: style === "long" || style === "ponytail" || style === "bun" || style === "bob" ? (r() < 0.6 ? "lash" : "round") : r() < 0.5 ? "round" : "dot",
    glasses: r() < 0.25,
    headwear: "none",
    hat: pick(r, HEADWEAR),
    top: pick(r, TOPS),
    pants: pick(r, PANTS),
    shoes: pick(r, SHOES),
    role,
  };
  const hw = r();
  if (!role) look.headwear = style === "afro" || style === "bun" ? "none" : hw < 0.14 ? "cap" : hw < 0.26 ? "beanie" : "none";
  if (role) {
    look.top = ROLE_COLORS[role];
    if (role === "pm") look.pants = "#2f3140";
    if (role === "frontend") look.headwear = "headphones";
    if (role === "qa") {
      look.headwear = "cap";
      look.hat = ROLE_COLORS.qa;
    }
  }
  return look;
}

// ---------------------------------------------------------------- templates
// Head templates cover rows 0..12, body templates rows 12..23 (index 0 = row 12).

const HEAD_FRONT = [
  "................",
  "................",
  "................",
  "....SSSSSSSS....",
  "...SSSSSSSSSS...",
  "..SSSSSSSSSSSS..",
  "..SSSSSSSSSSSS..",
  "..SSSSSSSSSSSS..",
  ".sSSSSSSSSSSSSs.",
  "..SSSSSSSSSSSS..",
  "...SSSSSSSSSS...",
  "....SSSSSSSS....",
  "......ssss......",
];

const HEAD_SIDE = [
  "................",
  "................",
  "................",
  "....SSSSSSSS....",
  "...SSSSSSSSSS...",
  "..SSSSSSSSSSSS..",
  "..SSSSSSSSSSSS..",
  "..SSSSSSSSsSSS..",
  ".SSSSSSSSSsSSS..",
  "..SSSSSSSSSSSS..",
  "...SSSSSSSSSS...",
  "....SSSSSSSS....",
  ".......sss......",
];

// Hair: front view and side view (facing left); back view is derived.
const HAIR: Record<HairStyle, { front: string[]; side: string[]; backBottom: number }> = {
  short: {
    backBottom: 10,
    front: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHHH..",
      "..HHH.HHHH.HHH..",
      "..HH........HH..",
      "..H..........H..",
    ],
    side: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHHH..",
      "..H..HHHHHHHHH..",
      "......HHHHHHHH..",
      "...........HHH..",
      "...........HHH..",
      "...........HHH..",
      "...........hh...",
    ],
  },
  spiky: {
    backBottom: 10,
    front: [
      "................",
      "...H...HH...H...",
      "..HHH.HHHH.HHH..",
      ".HHHHHHHHHHHHHH.",
      "..HHHHHHHHHHHH..",
      "..HH.HHH.HH.HH..",
      "..H..........H..",
    ],
    side: [
      "................",
      "...H...H...H....",
      "..HHH.HHHHHHH...",
      ".HHHHHHHHHHHHHH.",
      "..HHHHHHHHHHHHHH",
      "..H..HHHHHHHHHH.",
      "......HHHHHHHH..",
      "...........HHH..",
      "...........HHH..",
      "...........hh...",
    ],
  },
  long: {
    backBottom: 15,
    front: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      ".HHHHHHHHHHHHHH.",
      ".HHHHHH..HHHHHH.",
      ".HHH........HHH.",
      ".HH..........HH.",
      ".HH..........HH.",
      ".HH..........HH.",
      ".HHh........hHH.",
      ".HHHh......hHHH.",
      ".HHHH......HHHH.",
      ".HHH........HHH.",
      ".hH..........Hh.",
    ],
    side: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHHHH.",
      "..HH.HHHHHHHHHH.",
      "......HHHHHHHHH.",
      "........HHHHHHH.",
      "........HHHHHHH.",
      "........HHHHHHH.",
      "........HHHHHHH.",
      ".........HHHHHH.",
      ".........HHHHHH.",
      ".........hHHHH..",
      "..........hHH...",
    ],
  },
  ponytail: {
    backBottom: 10,
    front: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHHH..",
      "..HHHHH...HHHHH.",
      "..HH........HHH.",
      "..H..........HH.",
      ".............HH.",
      ".............hH.",
      "..............h.",
    ],
    side: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHXHH.",
      "..H..HHHHHHHXHHH",
      "......HHHHHHH.HH",
      "...........HH.HH",
      "...........HH.HH",
      "...........hh.Hh",
      "..............h.",
    ],
  },
  bun: {
    backBottom: 10,
    front: [
      "................",
      ".....HHHHHH.....",
      "....HHHhhHHH....",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHHH..",
      "..HHHHH..HHHHH..",
      "..HH........HH..",
      "..H..........H..",
    ],
    side: [
      "................",
      ".......HHHHHH...",
      "....HHHHhhHHH...",
      "..HHHHHHHHHHHH..",
      "..HHHHHHHHHHHH..",
      "..HH.HHHHHHHHH..",
      "......HHHHHHHH..",
      "...........HHH..",
      "...........HHH..",
      "...........hh...",
    ],
  },
  afro: {
    backBottom: 10,
    front: [
      "................",
      "...HHHHHHHHHH...",
      "..HHHhHHHHhHHH..",
      ".HHHHHHHHHHHHHH.",
      ".HHhHHHHHHHHhHH.",
      ".HHHHHHHHHHHHHH.",
      ".HHH........HHH.",
      ".HH..........HH.",
      ".Hh..........hH.",
      "..h..........h..",
    ],
    side: [
      "................",
      "...HHHHHHHHHH...",
      "..HHHHHHhHHHHH..",
      ".HHHHHHHHHHHHHH.",
      ".HHHHhHHHHHHhHH.",
      ".HHHHHHHHHHHHHH.",
      "..H...HHHHHHHHH.",
      "...........HHHH.",
      "...........HhHH.",
      "...........HHHH.",
      "............hh..",
    ],
  },
  bald: {
    backBottom: 0,
    front: [
      "................",
      "................",
      "................",
      "................",
      "................",
      "................",
      "..h..........h..",
      "..h..........h..",
    ],
    side: [
      "................",
      "................",
      "................",
      "................",
      "................",
      "................",
      "...........hhh..",
      "...........hhh..",
      "............h...",
    ],
  },
  bob: {
    backBottom: 11,
    front: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      ".HHHHHHHHHHHHHH.",
      ".HHHHHHHHHHHHHH.",
      ".HH..........HH.",
      ".HH..........HH.",
      ".HH..........HH.",
      ".HH..........HH.",
      ".hHH........HHh.",
    ],
    side: [
      "................",
      "....HHHHHHHH....",
      "...HHHHHHHHHH...",
      "..HHHHHHHHHHHH..",
      ".HHHHHHHHHHHHHH.",
      ".HHHHHHHHHHHHHH.",
      "......HHHHHHHHH.",
      ".......HHHHHHHH.",
      ".......HHHHHHHH.",
      ".......HHHHHHHH.",
      ".......hhHHHHHh.",
    ],
  },
};

const BEARD_FRONT = [
  "..HH........HH..",
  "..HHHH....HHHH..",
  "...HHHHMMHHHH...",
  "....HHHHHHHH....",
  "......hhhh......",
];
const BEARD_SIDE = [
  "........HH......",
  "..HHHHHHHH......",
  "..MHHHHHHH......",
  "...HHHHHH.......",
  ".....hh.........",
];

// Headwear templates start at row 0. X = hat color, x = hat shade, D = dark band, R = role/cup color
const CAP_FRONT = ["................", "....XXXXXXXX....", "...XXXXwwXXXX...", "..XXXXXXXXXXXX..", "..xxxxxxxxxxxx..", "...xxxxxxxxxx..."];
const CAP_SIDE = ["................", "....XXXXXXXX....", "...XXXXXXXXXX...", "..XXXXXXXXXXXX..", "xxxxxxxXXXXXXX..", ".xxxxx.........."];
const CAP_BACK = ["................", "....XXXXXXXX....", "...XXXXXXXXXX...", "..XXXXXXXXXXXX..", "..XXXXX..XXXXX..", "..XXXXXXXXXXXX.."];
const BEANIE_FRONT = ["................", "......XX........", "....XXXXXXXX....", "...XXXXXXXXXX...", "..XXXXXXXXXXXX..", "..xxxxxxxxxxxx.."];
const BEANIE_SIDE = ["................", ".......XX.......", "....XXXXXXXX....", "...XXXXXXXXXX...", "..XXXXXXXXXXXX..", "..xxxxxxxxxxxx.."];
const PHONES_FRONT = ["................", "....DDDDDDDD....", "...D........D...", "..D..........D..", "..D..........D..", "..D..........D..", ".RR..........RR.", ".RR..........RR.", ".RR..........RR."];
const PHONES_SIDE = ["................", "....DDDDDDDD....", "...D........D...", ".........D......", ".........D......", ".........D......", "........RRR.....", "........RRR.....", "........RRR....."];

// Bodies. T top, t top shade, S hand (skin), s neck, P pants, p pants shade, B shoes.
const BODY_FRONT_IDLE = [
  "......ssss......",
  "....TTTTTTTT....",
  "...tTTTTTTTTt...",
  "...tTTTTTTTTt...",
  "...tTTTTTTTTt...",
  "...S.TTTTTT.S...",
  "....PPPPPPPP....",
  "....PPPPPPPP....",
  "....PPP..PPP....",
  "....PPP..PPP....",
  "...BBBB..BBBB...",
  "................",
];
const BODY_FRONT_WALK_A = [
  "......ssss......",
  "....TTTTTTTT....",
  "...tTTTTTTTTt...",
  "...tTTTTTTTTt...",
  "...S.TTTTTT.t...",
  ".....TTTTTT.S...",
  "....PPPPPPPP....",
  "....PPPPPPPP....",
  "....PPP..PPP....",
  "....PPP..BBBB...",
  "...BBBB.........",
  "................",
];
const BODY_FRONT_SIT = [
  "......ssss......",
  "....TTTTTTTT....",
  "...tTTTTTTTTt...",
  "...tTTTTTTTTt...",
  "...S.TTTTTT.S...",
  "...PPPPPPPPPP...",
  "...PPPPppPPPP...",
  "...pPPp..pPPp...",
  "...BBBB..BBBB...",
  "................",
  "................",
  "................",
];
const BODY_FRONT_TYPE_A = [
  "......ssss......",
  "....TTTTTTTT....",
  "...tTTTTTTTTt...",
  "...tttSTTTTtt...",
  "...TTTTTTSttT...",
  "...PPPPPPPPPP...",
  "...PPPPppPPPP...",
  "...pPPp..pPPp...",
  "...BBBB..BBBB...",
  "................",
  "................",
  "................",
];
const BODY_BACK_SIT = [
  "......ssss......",
  "....TTTTTTTT....",
  "...tTTTTTTTTt...",
  "...tTTTTTTTTt...",
  "...S.TTTTTT.S...",
  "...PPPPPPPPPP...",
  "...pPPPPPPPPp...",
  "................",
  "................",
  "................",
  "................",
  "................",
];
const BODY_BACK_TYPE_A = [
  "......ssss......",
  "....TTTTTTTT....",
  "..TTTTTTTTTTTT..",
  "..TTtTTTTTTtTT..",
  "...TtTTTTTTtT...",
  "...PPPPPPPPPP...",
  "...pPPPPPPPPp...",
  "................",
  "................",
  "................",
  "................",
  "................",
];
const BODY_BACK_TYPE_B = [
  "......ssss......",
  "....TTTTTTTT....",
  "...TTTTTTTTTTT..",
  "..TTtTTTTTTtTT..",
  "..TTtTTTTTTtT...",
  "...PPPPPPPPPP...",
  "...pPPPPPPPPp...",
  "................",
  "................",
  "................",
  "................",
  "................",
];
const BODY_SIDE_IDLE = [
  ".......sss......",
  ".....TTTTTT.....",
  ".....TTTTTTT....",
  ".....TTttTTT....",
  ".....TTttTTT....",
  "......TSSTT.....",
  "......PPPPP.....",
  "......PPPPP.....",
  "......PPPP......",
  "......PPPP......",
  ".....BBBBB......",
  "................",
];
const BODY_SIDE_WALK_A = [
  ".......sss......",
  ".....TTTTTT.....",
  ".....TTTTTTT....",
  "....tTTTTTTtt...",
  "....SSTTTTTSS...",
  "......TTTTT.....",
  "......PPPPP.....",
  ".....PPPPPPP....",
  ".....PP...PPp...",
  "....PPP....pp...",
  "...BBBB....BBB..",
  "................",
];
const BODY_SIDE_WALK_B = [
  ".......sss......",
  ".....TTTTTT.....",
  ".....TTTTTTT....",
  ".....TTttTTT....",
  ".....TTttTTT....",
  "......TSSTT.....",
  "......PPPPP.....",
  "......PPPPP.....",
  "......PPpP......",
  ".....PPP.p......",
  ".....BBBBB......",
  "................",
];
const BODY_SIDE_SIT = [
  ".......sss......",
  ".....TTTTTT.....",
  ".....TTTTTTT....",
  ".....TTttTTT....",
  ".....TTttTTT....",
  "....SSSTTTT.....",
  "...PPPPPPPPP....",
  "...PPPPPPPPP....",
  "...PPP..........",
  "...PPP..........",
  "..BBBB..........",
  "................",
];
const BODY_SIDE_TYPE_A = [
  ".......sss......",
  ".....TTTTTT.....",
  ".....TTTTTTT....",
  "..SStttTTTTT....",
  ".....TTTTTTT....",
  "......TTTTT.....",
  "...PPPPPPPPP....",
  "...PPPPPPPPP....",
  "...PPP..........",
  "...PPP..........",
  "..BBBB..........",
  "................",
];
const BODY_SIDE_TYPE_B = [
  ".......sss......",
  ".....TTTTTT.....",
  ".....TTTTTTT....",
  "...SttTTTTTT....",
  "..S..TTTTTTT....",
  "......TTTTT.....",
  "...PPPPPPPPP....",
  "...PPPPPPPPP....",
  "...PPP..........",
  "...PPP..........",
  "..BBBB..........",
  "................",
];

const flipRows = (rows: string[]) => rows.map((r) => [...r].reverse().join(""));

// ---------------------------------------------------------------- composition

function emptyGrid(): Grid {
  return Array.from({ length: H }, () => Array<string | null>(W).fill(null));
}

function stamp(grid: Grid, rows: string[], top: number, colors: Record<string, string>) {
  rows.forEach((row, dy) => {
    const y = top + dy;
    if (y < 0 || y >= H) return;
    for (let x = 0; x < W; x++) {
      const ch = row[x]!;
      if (ch === ".") continue;
      const c = colors[ch];
      if (c) grid[y]![x] = c;
    }
  });
}

/** Back view hair: fill each row's full head width from the top down to `bottom`, plus long sides. */
function backHair(front: string[], bottom: number): string[] {
  const out: string[] = [];
  for (let y = 0; y < Math.max(front.length, bottom + 1); y++) {
    const f = front[y] ?? "";
    const head = HEAD_FRONT[y] ?? "";
    let lo = 99, hi = -1;
    for (let x = 0; x < W; x++) {
      if ((f[x] && f[x] !== ".") || (y <= bottom && head[x] && head[x] !== "." && head[x] !== "s")) {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    const hasHair = f.includes("H") || f.includes("h");
    if (y < 3 && hasHair) {
      out.push(f);
      continue;
    }
    if (hi < 0 || (!hasHair && y > bottom) || (y < 1 && !hasHair)) {
      out.push(".".repeat(W));
      continue;
    }
    let row = "";
    for (let x = 0; x < W; x++) row += x >= lo && x <= hi ? (y === Math.max(bottom, front.length - 1) ? "h" : "H") : ".";
    out.push(row);
  }
  return out;
}

const BALD_BACK = ["", "", "", "", "", "", "..hhhhhhhhhhhh..", "..hhhhhhhhhhhh..", "...hhhhhhhhhh..."];

interface Palette {
  [k: string]: string;
}

function palette(look: Look): Palette {
  const top = look.top;
  return {
    S: look.skin,
    s: shade(look.skin, -0.16),
    H: look.hair,
    h: shade(look.hair, -0.3),
    T: top,
    t: shade(top, -0.22),
    P: look.pants,
    p: shade(look.pants, -0.25),
    B: look.shoes,
    M: "#b9554f",
    X: look.hat,
    x: shade(look.hat, -0.25),
    w: WHITE,
    D: "#3a3a48",
    R: look.role ? shade(ROLE_COLORS[look.role], -0.1) : "#3a3a48",
  };
}

type Variant = { body: string[]; blink: boolean };

function bodyFrames(pose: SpritePose, facing: SpriteFacing): string[][] {
  const front = facing === "down";
  const back = facing === "up";
  if (front || back) {
    if (pose === "walk") return [BODY_FRONT_WALK_A, BODY_FRONT_IDLE, flipRows(BODY_FRONT_WALK_A), BODY_FRONT_IDLE];
    if (pose === "sit") return [front ? BODY_FRONT_SIT : BODY_BACK_SIT];
    if (pose === "type") return front ? [BODY_FRONT_TYPE_A, flipRows(BODY_FRONT_TYPE_A)] : [BODY_BACK_TYPE_A, BODY_BACK_TYPE_B];
    return [BODY_FRONT_IDLE];
  }
  if (pose === "walk") return [BODY_SIDE_WALK_A, BODY_SIDE_WALK_B, BODY_SIDE_WALK_A, BODY_SIDE_WALK_B];
  if (pose === "sit") return [BODY_SIDE_SIT];
  if (pose === "type") return [BODY_SIDE_TYPE_A, BODY_SIDE_TYPE_B];
  return [BODY_SIDE_IDLE];
}

/** Draw the face and role details for one frame; returns the grid before outlining. */
function compose(look: Look, facing: SpriteFacing, pose: SpritePose, body: string[], frame: number): Grid {
  const g = emptyGrid();
  const pal = palette(look);
  const side = facing === "left" || facing === "right";
  const seated = pose === "sit" || pose === "type";
  // seated characters sink 2 px; walking characters bob up on passing frames
  const dy = seated ? 2 : 0;
  const bob = pose === "walk" && frame % 2 === 1 ? -1 : 0;
  const headTop = dy + bob;

  // body
  stamp(g, body, 12 + dy, pal);
  roleBody(g, look, facing, 12 + dy, pal, pose);

  // head
  stamp(g, side ? HEAD_SIDE : HEAD_FRONT, headTop, pal);
  if (facing === "down") face(g, look, headTop);
  if (side) sideFace(g, look, headTop);

  // hair
  const hs = HAIR[look.style];
  if (facing === "down") stamp(g, hs.front, headTop, pal);
  else if (side) stamp(g, hs.side, headTop, pal);
  else {
    stamp(g, look.style === "bald" ? BALD_BACK : backHair(hs.front, hs.backBottom), headTop, pal);
    if (look.style === "ponytail") stamp(g, ["", "", "", "", "......XXXX......", ".....HHHHHH.....", ".....HHHHHH.....", "......HHHH......", "......HHHH......", "......HHHH......", ".......HH.......", ".......hh.......", "......hhhh......"], headTop, { ...pal, X: shade(look.hat, 0.1) });
    if (look.style === "bun") stamp(g, ["", ".....HHHHHH.....", "....HHHhhHHH...."], headTop, pal);
  }
  if (look.beard && facing === "down") stamp(g, BEARD_FRONT, headTop + 8, pal);
  if (look.beard && side) stamp(g, BEARD_SIDE, headTop + 8, pal);

  // glasses
  if (look.glasses && facing === "down") {
    const y = headTop + 7;
    for (const [l, eye, lens] of [[3, 5, 4], [9, 10, 11]] as const) {
      for (let x = l; x <= l + 3; x++) {
        g[y]![x] = FRAME;
        g[y + 2]![x] = FRAME;
      }
      g[y + 1]![l] = FRAME;
      g[y + 1]![l + 3] = FRAME;
      g[y + 1]![lens] = LENS;
      g[y + 1]![eye] = INK;
    }
    g[y]![7] = FRAME;
    g[y]![8] = FRAME;
  }
  if (look.glasses && side) {
    const y = headTop + 7;
    for (let x = 2; x <= 5; x++) {
      g[y]![x] = FRAME;
      g[y + 2]![x] = FRAME;
    }
    g[y + 1]![2] = FRAME;
    g[y + 1]![5] = FRAME;
    g[y + 1]![3] = LENS;
    g[y + 1]![4] = INK;
    for (let x = 6; x <= 8; x++) g[y]![x] = FRAME;
  }

  // headwear
  const hatPal = { ...pal };
  if (look.headwear === "cap") stamp(g, facing === "down" ? CAP_FRONT : side ? CAP_SIDE : CAP_BACK, headTop, hatPal);
  if (look.headwear === "beanie") stamp(g, side ? BEANIE_SIDE : BEANIE_FRONT, headTop, hatPal);
  if (look.headwear === "headphones") stamp(g, side ? PHONES_SIDE : PHONES_FRONT, headTop, pal);
  if (look.role === "qa" && facing === "down") g[headTop + 2]![7] = WHITE;

  if (facing === "right") return g.map((row) => [...row].reverse());
  return g;
}

function face(g: Grid, look: Look, top: number) {
  const y = top + 7;
  if (look.eyes === "dot") {
    for (const x of [5, 10]) {
      g[y]![x] = INK;
      g[y + 1]![x] = INK;
    }
  } else {
    for (const x of [4, 10]) {
      g[y]![x] = WHITE;
      g[y]![x + 1] = INK;
      g[y + 1]![x] = INK;
      g[y + 1]![x + 1] = INK;
    }
    if (look.eyes === "lash") {
      g[y - 1]![3] = INK;
      g[y - 1]![12] = INK;
    }
  }
  g[y + 2]![3] = "#f29b9b";
  g[y + 2]![12] = "#f29b9b";
  g[y + 3]![7] = "#b9554f";
  g[y + 3]![8] = "#b9554f";
}

function sideFace(g: Grid, look: Look, top: number) {
  const y = top + 7;
  if (look.eyes === "dot") {
    g[y]![4] = INK;
    g[y + 1]![4] = INK;
  } else {
    g[y]![3] = WHITE;
    g[y]![4] = INK;
    g[y + 1]![3] = INK;
    g[y + 1]![4] = INK;
    if (look.eyes === "lash") g[y - 1]![4] = INK;
  }
  g[y + 2]![5] = "#f29b9b";
  g[y + 3]![3] = "#b9554f";
}

/** Role-specific clothing details on the torso (tie, hoodie, badge). */
function roleBody(g: Grid, look: Look, facing: SpriteFacing, top: number, pal: Palette, pose: SpritePose) {
  const set = (x: number, y: number, c: string) => {
    if (g[y]?.[x]) g[y]![x] = c;
  };
  const front = facing === "down";
  const back = facing === "up";
  const side = !front && !back;
  if (!look.role) {
    // casual: a simple collar line
    if (front) for (const x of [6, 7, 8, 9]) set(x, top + 1, pal.t!);
    return;
  }
  if (look.role === "pm") {
    if (front) {
      for (let y = top + 1; y <= top + 4; y++) {
        set(6, y, WHITE);
        set(9, y, WHITE);
        set(7, y, "#f5b800");
        set(8, y, "#f5b800");
      }
      set(7, top + 4, "#c98f00");
      set(8, top + 4, "#c98f00");
      set(7, top + 5, "#c98f00");
      if (pose === "type") return;
      // clipboard in the left hand
      for (let y = top + 3; y <= top + 6; y++) for (let x = 11; x <= 13; x++) if (y > top + 3 || x === 12) g[y]![x] = y === top + 3 ? "#8a8d98" : x === 11 ? "#c9a46a" : "#f1ece2";
    }
    if (side) {
      set(5, top + 1, WHITE);
      set(5, top + 2, "#f5b800");
      set(4, top + 3, "#f5b800");
    }
  }
  if (look.role === "backend") {
    const hood = shade(pal.T!, -0.22);
    if (front) {
      for (const x of [4, 5, 10, 11]) g[top]![x] = hood;
      set(6, top + 2, WHITE);
      set(9, top + 2, WHITE);
      set(6, top + 3, WHITE);
      set(9, top + 3, WHITE);
      if (pose !== "sit" && pose !== "type") for (let x = 5; x <= 10; x++) set(x, top + 4, hood);
    }
    if (back) {
      // hood lying on the shoulders
      for (let x = 4; x <= 11; x++) g[top]![x] = hood;
      for (let x = 5; x <= 10; x++) set(x, top + 1, hood);
      for (let x = 6; x <= 9; x++) set(x, top + 2, hood);
    }
    if (side) {
      for (let x = 8; x <= 11; x++) g[top]![x] = hood;
      g[top - 1]![10] = hood;
      g[top - 1]![11] = hood;
    }
  }
  if (look.role === "qa") {
    if (front) {
      for (const x of [6, 9]) set(x, top + 1, WHITE);
      // magnifier badge on the chest
      set(10, top + 2, "#f5b800");
      set(10, top + 3, "#f5b800");
    }
    if (side) set(5, top + 1, WHITE);
  }
}

/** Dark outline around the silhouette (4-neighborhood). */
function outline(g: Grid): Grid {
  const out = g.map((row) => [...row]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (g[y]![x]) continue;
      if (g[y - 1]?.[x] || g[y + 1]?.[x] || g[y]![x - 1] || g[y]![x + 1]) out[y]![x] = OUTLINE;
    }
  return out;
}

function runs(g: Grid, keep: (x: number, y: number) => boolean): Run[] {
  const out: Run[] = [];
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      const c = g[y]![x];
      if (!c || !keep(x, y)) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < W && g[y]![x + w] === c && keep(x + w, y)) w++;
      out.push({ x, y, w, c });
      x += w;
    }
  }
  return out;
}

const cache = new Map<string, SpriteFrames>();

export function spriteFrames(seed: number, role: Role | undefined, pose: SpritePose, facing: SpriteFacing): SpriteFrames {
  const key = `${seed}|${role ?? ""}|${pose}|${facing}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const look = lookOf(seed, role);
  const grids = bodyFrames(pose, facing).map((body, i) => outline(compose(look, facing, pose, body, i)));
  const same = (x: number, y: number) => grids.every((gr) => gr[y]![x] === grids[0]![y]![x]);
  const base = runs(grids[0]!, same);
  const frames = grids.length > 1 ? grids.map((gr) => runs(gr, (x, y) => !same(x, y))) : [];
  // blink: close the eyes with skin color for a moment (front, standing or seated)
  let blink: Run[] = [];
  if (facing !== "up" && pose !== "walk") {
    const gr = grids[0]!;
    const b = emptyGrid();
    const top = pose === "sit" || pose === "type" ? 2 : 0;
    const xs = facing === "down" ? [4, 5, 10, 11] : facing === "left" ? [3, 4] : [11, 12];
    for (const x of xs) {
      if (gr[top + 7]![x] === INK || gr[top + 7]![x] === WHITE) b[top + 7]![x] = look.skin;
      if (gr[top + 8]![x] === INK) b[top + 8]![x] = shade(look.skin, -0.45);
    }
    if (look.glasses) for (const x of xs) b[top + 7]![x] = null;
    blink = runs(b, () => true);
  }
  const result = { base, frames, blink };
  cache.set(key, result);
  return result;
}
