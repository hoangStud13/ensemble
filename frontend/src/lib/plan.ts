// Small helpers for the team in the project wizard. Ticket planning happens on the server (PM agent).
import { translate } from "./i18n";
import { ROLES } from "./roles";
import type { Agent, Role } from "./types";

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Default first names per role; the team can rename agents later. */
const NAMES: Record<Role, string[]> = {
  pm: ["Paula", "Pia", "Paul"],
  frontend: ["Felix", "Frida", "Finn"],
  backend: ["Bruno", "Berta", "Ben"],
  qa: ["Quinn", "Quirin", "Kira"],
};

/** One new agent; `index` picks the default name (0 = first of that role). */
export function newAgent(role: Role, index: number): Agent {
  return {
    id: uid(),
    role,
    name: NAMES[role][index] ?? `${translate(ROLES[role].label)} ${index + 1}`,
    status: "idle",
    files: [],
    avatar: Math.floor(Math.random() * 1e6),
  };
}

export function buildAgents(counts: Record<Role, number>): Agent[] {
  return (Object.keys(counts) as Role[]).flatMap((role) => Array.from({ length: counts[role] }, (_, i) => newAgent(role, i)));
}
