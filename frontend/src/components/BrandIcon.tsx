import type { ConnectorId } from "../lib/types";
import { BRAND_ICONS } from "./brandIcons";

/** Logo of a connector's product in its brand color, inside a white tile. */
export function BrandIcon({ id, size = 20, tile = true }: { id: ConnectorId; size?: number; tile?: boolean }) {
  const icon = BRAND_ICONS[id];
  const svg = (
    <svg width={size} height={size} viewBox={icon.viewBox} aria-hidden="true" focusable="false">
      {icon.paths.map((p, i) => (
        <path key={i} d={p.d} fill={p.fill} />
      ))}
    </svg>
  );
  if (!tile) return svg;
  return (
    <span className="brand-tile" style={{ width: size + 14, height: size + 14 }}>
      {svg}
    </span>
  );
}
