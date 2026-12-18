// Pixel-art office furniture, top-down 3/4 view, drawn as SVG on a 16 px tile grid.
// Each piece is painted into a small pixel canvas (palette keys), then merged into <rect> runs.
import { useId } from "react";
import "./furniture.css";

/** One tile is 16 × 16 source pixels. */
export const TILE = 16;

export type FurnitureKind =
  | "desk" // 2×1 tiles, desk with monitor and keyboard
  | "chair" // 1×1
  | "plant" // 1×1
  | "coffee" // 1×1 coffee machine on a counter
  | "whiteboard" // 3×1 wall board with sticky notes
  | "meeting" // 3×2 meeting table
  | "sofa" // 2×1
  | "shelf" // 2×1 bookshelf (wall)
  | "printer" // 1×1
  | "water" // 1×1 water cooler
  | "rug" // 3×2 floor rug (place below other furniture)
  | "window" // 2×1 wall window
  | "clock"; // 1×1 wall clock

/** Footprint of each piece in tiles: [width, height]. */
export const FURNITURE_SIZE: Record<FurnitureKind, [number, number]> = {
  desk: [2, 1],
  chair: [1, 1],
  plant: [1, 1],
  coffee: [1, 1],
  whiteboard: [3, 1],
  meeting: [3, 2],
  sofa: [2, 1],
  shelf: [2, 1],
  printer: [1, 1],
  water: [1, 1],
  rug: [3, 2],
  window: [2, 1],
  clock: [1, 1],
};

export interface FurnitureProps {
  kind: FurnitureKind;
  /** pixel scale factor; 1 tile = TILE * scale px */
  scale?: number;
  /** desk only: monitor is on (someone works here) */
  active?: boolean;
  /** desk only: accent color (role color) for the monitor glow / desk mat */
  accent?: string;
}

// ---------- palette (light from top-left) ----------

const PAL: Record<string, string> = {
  k: "#2b1d1a", // outline
  Z: "#ecc48f", // wood highlight
  W: "#d9a066", // wood light
  w: "#b97a45", // wood mid
  d: "#8a5530", // wood dark
  D: "#5e3820", // wood darkest
  G: "#f3f3f6", // plastic light
  g: "#c7cbd5",
  h: "#8e94a4",
  H: "#5b6072",
  S: "#1c2132", // screen off
  s: "#2f3854",
  L: "#9bd86a", // leaf
  l: "#5fae48",
  m: "#2f7a3d",
  P: "#e3895a", // terracotta pot
  p: "#b85d36",
  q: "#843f24",
  O: "#ffffff",
  F: "#efe6d2", // paper
  f: "#d3c7ad",
  R: "#e5574e",
  r: "#a83a34",
  Y: "#f7cd4b",
  y: "#d49b2a",
  C: "#5fbcec",
  c: "#2f84c0",
  V: "#a982dc",
  v: "#7a59b0",
  E: "#9ad66a",
  e: "#5fa443",
  K: "#f6a0c3",
  Q: "#72c7c1", // teal fabric
  T: "#48a39e",
  t: "#337d79",
  u: "#235956",
  A: "#b4e4fa", // water / sky
  a: "#62b6e6",
  N: "#e9a47a", // rug
  M: "#c8603f",
  z: "rgba(43,29,26,0.22)", // floor shadow
};

/** Desk mat / role accent. */
const ACCENT_KEY = "x";
const DEFAULT_ACCENT = "#6d8fd6";

// ---------- tiny pixel canvas ----------

class Canvas {
  readonly px: (string | null)[];
  constructor(readonly w: number, readonly h: number) {
    this.px = new Array<string | null>(w * h).fill(null);
  }
  dot(x: number, y: number, c: string) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: string) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, c);
  }
  /** filled rectangle with a 1px outline */
  box(x: number, y: number, w: number, h: number, fill: string, line = "k") {
    this.rect(x, y, w, h, line);
    this.rect(x + 1, y + 1, w - 2, h - 2, fill);
  }
  /** box with clipped (rounded) corners */
  round(x: number, y: number, w: number, h: number, fill: string, line = "k") {
    this.rect(x + 1, y, w - 2, h, line);
    this.rect(x, y + 1, w, h - 2, line);
    this.rect(x + 1, y + 1, w - 2, h - 2, fill);
  }
  /** ASCII art, one char per pixel; '.' and ' ' are transparent */
  art(x: number, y: number, rows: string[]) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = row[i];
        if (c !== "." && c !== " ") this.dot(x + i, y + j, c);
      }
    });
  }
}

interface Run {
  x: number;
  y: number;
  w: number;
  h: number;
  c: string;
}

/** merge pixels into horizontal runs, then stack identical runs vertically */
function toRuns(cv: Canvas): Run[] {
  const rows: Run[][] = [];
  for (let y = 0; y < cv.h; y++) {
    const row: Run[] = [];
    let x = 0;
    while (x < cv.w) {
      const c = cv.px[y * cv.w + x];
      if (!c) {
        x++;
        continue;
      }
      let e = x + 1;
      while (e < cv.w && cv.px[y * cv.w + e] === c) e++;
      row.push({ x, y, w: e - x, h: 1, c });
      x = e;
    }
    rows.push(row);
  }
  const out: Run[] = [];
  let open = new Map<string, Run>();
  for (const row of rows) {
    const next = new Map<string, Run>();
    for (const r of row) {
      const key = `${r.x}:${r.w}:${r.c}`;
      const prev = open.get(key);
      if (prev && prev.y + prev.h === r.y) {
        prev.h++;
        next.set(key, prev);
      } else {
        out.push(r);
        next.set(key, r);
      }
    }
    open = next;
  }
  return out;
}

// ---------- drawings ----------

function drawDesk(cv: Canvas) {
  cv.rect(1, 15, 30, 1, "z");
  // top + front apron
  cv.box(0, 4, 32, 11, "W");
  cv.rect(1, 5, 30, 1, "Z");
  cv.rect(1, 11, 30, 1, "w");
  cv.rect(1, 12, 30, 2, "d");
  cv.rect(3, 7, 5, 1, "w");
  cv.rect(23, 10, 6, 1, "w");
  // drawer
  cv.rect(21, 12, 8, 2, "w");
  cv.rect(21, 12, 1, 2, "D");
  cv.rect(24, 12, 2, 1, "Y");
  // legs
  cv.rect(1, 15, 3, 1, "k");
  cv.rect(28, 15, 3, 1, "k");
  // paper stack
  cv.art(2, 6, ["kkkkk", "kFFFfk", "kFFFFk", "kffffk", ".kkkk"]);
  // desk mat + keyboard
  cv.rect(7, 9, 18, 2, ACCENT_KEY);
  cv.box(9, 9, 14, 3, "G");
  cv.art(10, 10, ["hGhGhGhGhGhG"]);
  // monitor
  cv.rect(13, 8, 6, 1, "H");
  cv.rect(15, 7, 2, 1, "H");
  cv.box(9, 0, 14, 8, "H");
  cv.rect(10, 1, 12, 1, "h");
  cv.rect(10, 1, 12, 5, "S");
  cv.dot(20, 6, "E");
  // mug
  cv.art(25, 5, ["kkkk.", "kDDk.", "kRRkk", "kRRk.k", "krrkk", ".kk.."]);
}

function drawChair(cv: Canvas) {
  cv.rect(3, 15, 10, 1, "z");
  cv.art(0, 0, [
    "................",
    "....kkkkkkkk....",
    "...kQTTTTTTTk...",
    "...kTTTTTTTtk...",
    "...kTTTTTTTtk...",
    "...kTTTTTTTtk...",
    "...ktttttttuk...",
    "..kkkkkkkkkkkk..",
    ".kQQTTTTTTTTTtk.",
    ".kTTTTTTTTTTTtk.",
    ".kttttttttttttk.",
    "..kkkkkhHkkkkk..",
    ".......hH.......",
    "...kkkkhHkkkk...",
    "..khhhhhhhhhhhk.",
    "..kk...kk...kk..",
  ]);
}

function drawPlant(cv: Canvas) {
  cv.rect(3, 15, 10, 1, "z");
  cv.art(0, 0, [
    "......kkk.......",
    "..kk.kLLLk.kkk..",
    ".kLLkkLLlkkLLLk.",
    ".kLLLkLlLkLLllk.",
    "..klLLkLlLLlmk..",
    "kkkllLLlLLlmkkk.",
    "kLLLkllLlLlmkLLk",
    ".kLLLkmlLlmkLLlk",
    "..kllLLmlmLLllk.",
    "..kmmlllmlllmmk.",
    "..kkkkkkkkkkkk..",
    "..kPPPPPPPPPpk..",
    "...kPPPPPPPpk...",
    "...kPPPPPPPpk...",
    "...kpppppppqk...",
    "....kkkkkkkk....",
  ]);
  cv.dot(4, 11, "N");
}

function drawCoffee(cv: Canvas) {
  // counter
  cv.box(0, 8, 16, 8, "g");
  cv.rect(1, 9, 14, 1, "G");
  cv.rect(1, 11, 14, 1, "k");
  cv.rect(1, 12, 14, 3, "w");
  cv.rect(8, 12, 1, 3, "d");
  cv.rect(6, 13, 1, 1, "D");
  cv.rect(10, 13, 1, 1, "D");
  // machine
  cv.box(1, 0, 10, 11, "H");
  cv.rect(2, 1, 8, 1, "h");
  cv.rect(2, 2, 1, 7, "h");
  cv.rect(3, 2, 5, 2, "S");
  cv.dot(4, 2, "E");
  cv.dot(6, 2, "R");
  cv.rect(3, 5, 6, 5, "D");
  cv.rect(5, 5, 2, 1, "g");
  cv.art(4, 7, ["kGGk", "kGgk", ".kk."]);
  // cup on counter
  cv.art(11, 6, ["kkkk.", "kDDkk", "kOOk.k", "kggkk", ".kk.."]);
}

function drawWhiteboard(cv: Canvas) {
  cv.rect(3, 15, 42, 1, "z");
  cv.box(1, 0, 46, 14, "g");
  cv.rect(2, 1, 44, 1, "G");
  cv.rect(3, 2, 42, 10, "O");
  cv.rect(3, 11, 42, 1, "F");
  // marker tray
  cv.rect(4, 13, 40, 2, "k");
  cv.rect(5, 13, 38, 1, "h");
  cv.rect(9, 13, 3, 1, "R");
  cv.rect(13, 13, 3, 1, "c");
  cv.rect(17, 13, 3, 1, "e");
  cv.rect(36, 13, 4, 1, "G");
  // sticky notes
  const note = (x: number, y: number, c: string, s: string) => {
    cv.rect(x, y, 5, 4, c);
    cv.rect(x, y + 4, 5, 1, s);
    cv.rect(x + 1, y + 1, 3, 1, s);
  };
  note(4, 3, "Y", "y");
  note(10, 5, "K", "R");
  note(34, 3, "C", "c");
  note(40, 4, "E", "e");
  note(37, 8, "V", "v");
  // scribbles + mini chart
  cv.rect(17, 3, 10, 1, "c");
  cv.rect(17, 5, 7, 1, "h");
  cv.rect(17, 7, 9, 1, "h");
  cv.rect(17, 9, 5, 1, "h");
  cv.rect(29, 8, 1, 3, "R");
  cv.rect(31, 6, 1, 5, "e");
  cv.rect(33, 9, 1, 2, "c");
  cv.rect(28, 10, 7, 1, "H");
  cv.art(5, 9, ["k.k", ".k."]);
  cv.art(10, 10, ["kk"]);
}

function drawMeeting(cv: Canvas) {
  cv.rect(4, 30, 40, 2, "z");
  cv.round(1, 2, 46, 25, "W");
  // softer, oval-ish corners
  for (const [x, y] of [[1, 3], [2, 2], [46, 3], [45, 2]]) cv.dot(x, y, "");
  for (const [x, y] of [[2, 3], [45, 3]]) cv.dot(x, y, "k");
  cv.rect(3, 4, 42, 1, "Z");
  cv.rect(1, 23, 46, 1, "k");
  cv.rect(2, 22, 44, 1, "w");
  cv.rect(2, 24, 44, 2, "d");
  // grain
  cv.rect(6, 7, 10, 1, "w");
  cv.rect(26, 18, 12, 1, "w");
  cv.rect(30, 6, 8, 1, "w");
  cv.rect(10, 17, 6, 1, "w");
  // pedestals
  cv.box(8, 26, 5, 4, "d");
  cv.box(35, 26, 5, 4, "d");
  // laptop
  cv.art(6, 9, ["kkkkkkkkk", "khssssshk", "khCCssshk", "khsCCCshk", "kkkkkkkkk", "kgGGGGGgk", "kkkkkkkkk"]);
  // papers
  cv.art(30, 12, ["kkkkkk.", "kFFFFfk", "kFfffFk", "kFFFFfkk", "kFfffFFk", ".kkkkkk"]);
  // centerpiece plant
  cv.art(20, 6, [".kkkk..", "kLLlLk.", "kLlLlmk", ".kmlmk.", ".kPPpk.", "..kkk.."]);
  // mugs
  cv.art(37, 4, ["kkk", "kDk", "kRk", "kkk"]);
  cv.art(14, 15, ["kkk", "kDk", "kCk", "kkk"]);
}

function drawSofa(cv: Canvas) {
  cv.rect(2, 15, 28, 1, "z");
  cv.round(2, 0, 28, 9, "T");
  cv.rect(3, 1, 26, 1, "Q");
  cv.rect(3, 7, 26, 1, "t");
  // seat cushions
  cv.box(4, 7, 13, 5, "T");
  cv.box(16, 7, 12, 5, "T");
  cv.rect(5, 8, 11, 1, "Q");
  cv.rect(17, 8, 10, 1, "Q");
  // base
  cv.box(3, 11, 26, 4, "t");
  cv.rect(4, 13, 24, 1, "u");
  // arms
  cv.round(0, 4, 5, 11, "T");
  cv.rect(1, 5, 3, 1, "Q");
  cv.rect(1, 12, 3, 2, "t");
  cv.round(27, 4, 5, 11, "T");
  cv.rect(28, 5, 3, 1, "Q");
  cv.rect(28, 12, 3, 2, "t");
  // pillow
  cv.art(6, 3, [".kkkkk.", "kYYYYyk", "kYyYYyk", "kyyyyyk", ".kkkkk."]);
  // feet
  cv.rect(2, 15, 2, 1, "D");
  cv.rect(28, 15, 2, 1, "D");
}

function drawShelf(cv: Canvas) {
  cv.box(0, 0, 32, 16, "w");
  cv.rect(1, 1, 30, 1, "W");
  cv.rect(2, 2, 28, 5, "D");
  cv.rect(2, 9, 28, 5, "D");
  cv.rect(1, 7, 30, 1, "W");
  cv.rect(1, 8, 30, 1, "d");
  cv.rect(1, 14, 30, 1, "d");
  // books: [width, height, color, spine]
  const books: [number, number, string, string][][] = [
    [[2, 5, "R", "r"], [2, 4, "C", "c"], [3, 5, "Y", "y"], [2, 3, "E", "e"], [2, 4, "V", "v"], [1, 0, "", ""], [2, 5, "K", "R"], [2, 4, "c", "k"], [5, 0, "", ""], [2, 5, "e", "k"], [3, 4, "R", "r"]],
    [[3, 4, "V", "v"], [2, 5, "C", "c"], [2, 5, "y", "k"], [2, 3, "R", "r"], [6, 0, "", ""], [2, 4, "E", "e"], [2, 5, "c", "k"], [3, 5, "K", "R"], [2, 4, "Y", "y"]],
  ];
  books.forEach((row, ri) => {
    const base = ri === 0 ? 7 : 14;
    let x = 2;
    for (const [w, h, c, s] of row) {
      if (h) {
        cv.rect(x, base - h, w, h, c);
        cv.rect(x + w - 1, base - h, 1, h, s);
        cv.rect(x, base - h + 1, w - (w > 1 ? 1 : 0), 1, "O");
        cv.rect(x, base - h + 1, w, 1, w > 1 ? c : s);
        cv.dot(x, base - h + 2, w > 1 ? "F" : c);
      }
      x += w;
    }
  });
  // small plant on the top shelf gap
  cv.art(19, 2, [".LL..", "LlLm.", ".mlm.", ".PPp.", ".ppq."]);
  // trophy on the bottom gap
  cv.art(14, 9, [".YYY.", ".YyY.", "..y..", ".yyy.", ".....",]);
}

function drawPrinter(cv: Canvas) {
  cv.rect(2, 15, 12, 1, "z");
  // cabinet
  cv.box(2, 9, 12, 7, "w");
  cv.rect(3, 10, 10, 1, "W");
  cv.rect(8, 11, 1, 4, "d");
  cv.dot(6, 12, "D");
  cv.dot(10, 12, "D");
  // paper in feeder
  cv.art(4, 0, ["kkkkkkkk", "kFFFFFFk", "kFffffFk"]);
  // body
  cv.box(1, 2, 14, 9, "g");
  cv.rect(2, 3, 12, 2, "G");
  cv.rect(2, 5, 12, 1, "h");
  cv.rect(3, 7, 8, 1, "H");
  cv.art(3, 8, ["kOOOOOOk", "kFFFFFFk"]);
  cv.dot(12, 7, "E");
}

function drawWater(cv: Canvas) {
  cv.rect(3, 15, 10, 1, "z");
  // bottle
  cv.round(4, 0, 8, 7, "A");
  cv.rect(9, 1, 2, 5, "a");
  cv.rect(5, 1, 1, 3, "O");
  cv.rect(5, 3, 6, 1, "a");
  cv.rect(6, 6, 4, 2, "k");
  cv.rect(7, 6, 2, 1, "a");
  // body
  cv.box(3, 7, 10, 9, "G");
  cv.rect(10, 8, 2, 7, "g");
  cv.rect(4, 8, 6, 1, "O");
  cv.rect(5, 10, 6, 3, "h");
  cv.dot(6, 10, "R");
  cv.dot(9, 10, "c");
  cv.rect(5, 12, 6, 1, "H");
}

function drawRug(cv: Canvas) {
  cv.round(1, 2, 46, 28, "M");
  cv.rect(3, 4, 42, 24, "N");
  cv.rect(5, 6, 38, 20, "M");
  cv.rect(6, 7, 36, 18, "N");
  // diamond motif
  for (let i = 0; i < 8; i++) {
    cv.rect(24 - i, 9 + i, 1 + 2 * i, 1, i % 2 ? "Y" : "M");
    cv.rect(24 - i, 22 - i, 1 + 2 * i, 1, i % 2 ? "Y" : "M");
  }
  cv.rect(21, 15, 7, 2, "M");
  // fringe
  for (let y = 4; y < 28; y += 2) {
    cv.dot(0, y, "F");
    cv.dot(47, y, "F");
  }
}

function drawWindow(cv: Canvas) {
  cv.box(2, 0, 28, 14, "G");
  cv.rect(4, 2, 24, 10, "A");
  cv.rect(4, 2, 24, 3, "a");
  cv.rect(4, 5, 24, 2, "C");
  // cloud
  cv.art(7, 4, [".OOO..", "OOOOOO"]);
  // glare
  cv.rect(19, 7, 1, 1, "O");
  cv.rect(20, 6, 1, 1, "O");
  cv.rect(21, 5, 1, 1, "O");
  cv.rect(9, 10, 1, 1, "O");
  cv.rect(10, 9, 1, 1, "O");
  // mullions
  cv.rect(15, 1, 2, 12, "g");
  cv.rect(3, 6, 26, 1, "g");
  // sill
  cv.rect(1, 13, 30, 2, "k");
  cv.rect(2, 13, 28, 1, "G");
}

function drawClock(cv: Canvas) {
  cv.art(2, 1, [
    "....kkkk....",
    "..kkGGGGkk..",
    ".kGGGkGGGgk.",
    ".kGGGkGGGgk.",
    "kGGGGkGGGGgk",
    "kGkGGkGGGkgk",
    "kGGGGGkkGGgk",
    "kGGGGGGGGGgk",
    ".kGGGGGGGgk.",
    ".kggGkGGggk.",
    "..kkgggggk..",
    "....kkkk....",
  ]);
}

const DRAW: Record<FurnitureKind, (cv: Canvas) => void> = {
  desk: drawDesk,
  chair: drawChair,
  plant: drawPlant,
  coffee: drawCoffee,
  whiteboard: drawWhiteboard,
  meeting: drawMeeting,
  sofa: drawSofa,
  shelf: drawShelf,
  printer: drawPrinter,
  water: drawWater,
  rug: drawRug,
  window: drawWindow,
  clock: drawClock,
};

const cache = new Map<FurnitureKind, Run[]>();
function sprite(kind: FurnitureKind): Run[] {
  let runs = cache.get(kind);
  if (!runs) {
    const [w, h] = FURNITURE_SIZE[kind];
    const cv = new Canvas(w * TILE, h * TILE);
    DRAW[kind](cv);
    runs = toRuns(cv);
    cache.set(kind, runs);
  }
  return runs;
}

// ---------- animated overlays ----------

// code lines on the monitor: [indent, length, tone] or null for a blank row
const CODE: ([number, number, 0 | 1 | 2] | null)[] = [
  [0, 6, 0],
  [1, 8, 1],
  null,
  [1, 5, 0],
  [2, 7, 1],
  [2, 4, 2],
  null,
  [0, 9, 1],
  [1, 6, 0],
  null,
];

function Screen({ accent }: { accent: string }) {
  const clip = `ofc-scr-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const tones = [accent, "#e8eefc", "#8fa0c8"];
  return (
    <g>
      <clipPath id={clip}>
        <rect x={10} y={1} width={12} height={5} />
      </clipPath>
      <rect x={10} y={1} width={12} height={5} fill="#141a2c" />
      <g clipPath={`url(#${clip})`}>
        <g className="ofc-anim ofc-scroll">
          {[0, 1].flatMap((rep) =>
            CODE.map((line, i) =>
              line ? (
                <rect key={`${rep}-${i}`} x={11 + line[0]} y={1 + rep * CODE.length + i} width={line[1]} height={1} fill={tones[line[2]]} />
              ) : null,
            ),
          )}
        </g>
        <rect className="ofc-anim ofc-flicker" x={10} y={1} width={12} height={5} fill={accent} opacity={0.18} />
      </g>
      <rect x={9} y={8} width={14} height={1} fill={accent} opacity={0.35} />
    </g>
  );
}

function Steam({ x, y }: { x: number; y: number }) {
  return (
    <g className="ofc-anim ofc-steam" fill="#ffffff">
      <rect x={x} y={y} width={1} height={2} />
      <rect x={x + 1} y={y - 2} width={1} height={2} />
      <rect x={x} y={y - 4} width={1} height={1} />
    </g>
  );
}

export function Furniture({ kind, scale = 3, active, accent }: FurnitureProps) {
  const [w, h] = FURNITURE_SIZE[kind];
  const acc = accent ?? DEFAULT_ACCENT;
  return (
    <svg
      className="ofc-furniture"
      width={w * TILE * scale}
      height={h * TILE * scale}
      viewBox={`0 0 ${w * TILE} ${h * TILE}`}
      shapeRendering="crispEdges"
      aria-hidden
    >
      {sprite(kind).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.c === ACCENT_KEY ? acc : PAL[r.c]} />
      ))}
      {kind === "desk" &&
        (active ? (
          <Screen accent={acc} />
        ) : (
          <g fill={PAL.s}>
            <rect x={18} y={2} width={1} height={1} />
            <rect x={19} y={1} width={1} height={1} />
            <rect x={17} y={3} width={1} height={1} />
          </g>
        ))}
      {kind === "coffee" && <Steam x={12} y={4} />}
      {kind === "printer" && <rect className="ofc-anim ofc-led" x={12} y={7} width={1} height={1} fill="#4be36a" />}
      {kind === "water" && (
        <g className="ofc-anim ofc-bubble" fill="#ffffff">
          <rect x={7} y={4} width={1} height={1} />
        </g>
      )}
      {kind === "clock" && (
        <g className="ofc-anim ofc-tick" fill={PAL.r}>
          <rect x={8} y={7} width={1} height={1} />
          <rect x={8} y={8} width={1} height={1} />
        </g>
      )}
    </svg>
  );
}

// ---------- floor and wall ----------

function svgUrl(w: number, h: number, body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const r = (x: number, y: number, w: number, h: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;

// wooden planks, 32 × 16 source pixels: four rows of staggered planks
const FLOOR_URL = (() => {
  const shades = ["#e4c9a0", "#e0c399", "#e7cda6", "#dfc196"];
  const seams = [
    [6, 22],
    [14, 30],
    [2, 18],
    [10, 26],
  ];
  let body = "";
  seams.forEach(([a, b], row) => {
    const y = row * 4;
    const segs: [number, number][] = [
      [0, a],
      [a, b],
      [b, 32],
    ];
    segs.forEach(([s, e], i) => {
      if (e <= s) return;
      body += r(s, y, e - s, 3, shades[(row + i) % shades.length]);
      body += r(s, y, e - s, 1, "#ead2ad");
    });
    body += r(0, y + 3, 32, 1, "#d0ad80");
    body += r(a, y, 1, 3, "#d0ad80") + r(b, y, 1, 3, "#d0ad80");
  });
  return svgUrl(32, 16, body);
})();

/** CSS background for the floor (wooden planks), at the given scale. */
export function floorStyle(scale = 3): React.CSSProperties {
  const s = TILE * scale;
  return {
    backgroundColor: "#e3c79e",
    backgroundImage: FLOOR_URL,
    backgroundSize: `${s * 2}px ${s}px`,
    imageRendering: "pixelated",
  };
}

// soft blue wall with molding, wainscot and baseboard, 16 × 24 source pixels
const WALL_URL = svgUrl(
  16,
  24,
  r(0, 0, 16, 24, "#c9d7ec") +
    r(0, 2, 1, 11, "#c3d1e8") +
    r(0, 0, 16, 1, "#7e90b3") +
    r(0, 1, 16, 1, "#a9b9d6") +
    r(0, 13, 16, 1, "#eef3fb") +
    r(0, 14, 16, 1, "#9aabca") +
    r(0, 15, 16, 7, "#b3c3de") +
    r(2, 16, 12, 1, "#a2b3d1") +
    r(2, 16, 1, 5, "#a2b3d1") +
    r(3, 20, 11, 1, "#c4d2ea") +
    r(13, 17, 1, 4, "#c4d2ea") +
    r(0, 22, 16, 1, "#b98552") +
    r(0, 23, 16, 1, "#9a6a40"),
);

/** CSS for the top wall strip (height in tiles). */
export function wallStyle(scale = 3): React.CSSProperties {
  const s = TILE * scale;
  return {
    height: s * 1.5,
    backgroundColor: "#c9d7ec",
    backgroundImage: WALL_URL,
    backgroundSize: `${s}px ${s * 1.5}px`,
    backgroundRepeat: "repeat-x",
    imageRendering: "pixelated",
    borderBottom: `${scale * 2}px solid #5e3c24`,
  };
}
