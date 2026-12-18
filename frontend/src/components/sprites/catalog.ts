// Fixed avatar catalog: one seed for every combination of skin tone and hair style,
// so the gallery always shows the same, varied set of people to choose from.
import { HAIR_STYLES, lookOf } from "./pixelArt";

function buildCatalog(): number[] {
  const bySkin = new Map<string, Map<string, number>>();
  for (let seed = 1; seed < 20000; seed++) {
    const look = lookOf(seed);
    let styles = bySkin.get(look.skin);
    if (!styles) bySkin.set(look.skin, (styles = new Map()));
    if (!styles.has(look.style)) styles.set(look.style, seed);
  }
  // Interleave so neighbours in the grid differ in both skin tone and hair style.
  const skins = [...bySkin.values()];
  const out: number[] = [];
  HAIR_STYLES.forEach((style, i) => {
    skins.forEach((styles, j) => {
      const seed = skins[(i + j) % skins.length]!.get(style) ?? styles.get(style);
      if (seed !== undefined && !out.includes(seed)) out.push(seed);
    });
  });
  return out;
}

/** About 48 seeds, stable across reloads. */
export const AVATAR_CATALOG: readonly number[] = buildCatalog();
