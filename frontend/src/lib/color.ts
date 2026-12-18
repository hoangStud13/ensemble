/** Text color that stays readable on `hex`: dark on light colors (orange, green, pink), white on dark ones. */
export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#fff";
  const n = Number.parseInt(m[1]!, 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  // Pick whichever of near-black or white gives the higher contrast ratio.
  return (lum + 0.05) / 0.05 > 1.05 / (lum + 0.05) ? "#1d1d1b" : "#fff";
}
