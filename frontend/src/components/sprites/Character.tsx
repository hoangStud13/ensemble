// Full-body 2D pixel character (16×24, retro platformer style) used for avatars and the office.
// Look (skin, hair, clothes, accessories) comes from the seed; agents wear their role color and a role item.
import { memo } from "react";
import type { Role } from "../../lib/types";
import { spriteFrames, type Run } from "./pixelArt";
import "./sprites.css";

/** Base sprite size in pixels before scaling: 16 wide, 24 tall. */
export const CHAR_W = 16;
export const CHAR_H = 24;

export type Pose = "idle" | "walk" | "sit" | "type";
export type Facing = "down" | "up" | "left" | "right";

export interface CharacterProps {
  /** stable seed: same seed → same look (hair, skin, clothes) */
  seed: number;
  /** agents wear their role color and a role item; humans have no role */
  role?: Role;
  pose?: Pose;
  facing?: Facing;
  /** pixel scale factor, e.g. 3 → 48×72 px */
  scale?: number;
  className?: string;
}

function Rects({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.c} />
      ))}
    </>
  );
}

export const Character = memo(function Character({ seed, role, pose = "idle", facing = "down", scale = 3, className }: CharacterProps) {
  const { base, frames, blink } = spriteFrames(seed, role, pose, facing);
  return (
    <svg
      className={`spr spr--${pose} ${className ?? ""}`}
      width={CHAR_W * scale}
      height={CHAR_H * scale}
      viewBox={`0 0 ${CHAR_W} ${CHAR_H}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      data-pose={pose}
      data-facing={facing}
    >
      <g>
        <Rects runs={base} />
      </g>
      {frames.map((runs, i) => (
        <g key={i} className={`spr-frame spr-f${i}`}>
          <Rects runs={runs} />
        </g>
      ))}
      {blink.length > 0 && (
        <g className="spr-blink" style={{ animationDelay: `-${(seed % 37) / 10}s` }}>
          <Rects runs={blink} />
        </g>
      )}
    </svg>
  );
});

/** Head and shoulders of the same character, for avatars. Fills a square of `size` px. */
export const CharacterBust = memo(function CharacterBust({ seed, role, size = 32 }: { seed: number; role?: Role; size?: number }) {
  const { base } = spriteFrames(seed, role, "idle", "down");
  return (
    <svg className="spr-bust" width={size} height={size} viewBox="0 1 16 16" shapeRendering="crispEdges" aria-hidden="true">
      <Rects runs={base} />
    </svg>
  );
});

/** Stable numeric seed from any string (e.g. a person's name). */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
