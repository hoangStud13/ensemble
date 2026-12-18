// 2D pixel avatar: head and shoulders of the agent's (or person's) pixel character on a tinted tile.
// Agents wear their role color and role item; humans get a neutral tile.
import { memo, type CSSProperties } from "react";
import { useT } from "../lib/i18n";
import { ROLES } from "../lib/roles";
import { useStore } from "../lib/store";
import type { Agent, Role } from "../lib/types";
import { CharacterBust, seedOf } from "./sprites/Character";

interface Props {
  agent: Pick<Agent, "id" | "role" | "avatar" | "name">;
  size?: number;
  className?: string;
}

/** Tile colors: tinted with the role color for agents, neutral for humans. */
export function avatarTile(role?: Role): { background: string; borderColor: string } {
  if (!role) return { background: "var(--person-bg)", borderColor: "var(--person-border)" };
  const color = ROLES[role].color;
  // mixed with the surface token so the tint follows light and dark mode
  return { background: `color-mix(in srgb, ${color} 15%, var(--surface))`, borderColor: `color-mix(in srgb, ${color} 40%, var(--surface))` };
}

function tile(size: number, role?: Role): CSSProperties {
  return { width: size, height: size, ...avatarTile(role), placeItems: "end center", overflow: "hidden" };
}

/** Pixel avatar on a tinted tile. Deterministic for the same agent. */
export const AgentAvatar = memo(function AgentAvatar({ agent, size = 32, className }: Props) {
  const t = useT();
  const seed = agent.avatar ?? seedOf(agent.id);
  return (
    <span className={`agent-avatar ${className ?? ""}`} style={tile(size, agent.role)} title={`${agent.name}, ${t(ROLES[agent.role].label)}`}>
      <CharacterBust seed={seed} role={agent.role} size={Math.round(size * 0.9)} />
    </span>
  );
});

/** Pixel avatar for a human (customer, team member): same tile, neutral tint, no role. */
export const PersonAvatar = memo(function PersonAvatar({ name, size = 32, seed }: { name: string; size?: number; seed?: number }) {
  return (
    <span className="agent-avatar" style={tile(size)} title={name}>
      <CharacterBust seed={seed ?? seedOf(name)} size={Math.round(size * 0.9)} />
    </span>
  );
});

/** Seed of a person's avatar: the logged-in user's chosen avatar, otherwise derived from the name. */
export function usePersonSeed(name: string): number {
  const { user } = useStore();
  return user && user.name === name && user.avatar !== undefined ? user.avatar : seedOf(name);
}

/** Avatar of a person; uses the avatar chosen in the profile when it is the logged-in user. */
export function MeAvatar({ name, size = 32 }: { name: string; size?: number }) {
  return <PersonAvatar name={name} size={size} seed={usePersonSeed(name)} />;
}
