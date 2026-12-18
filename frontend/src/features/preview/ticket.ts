import { uid } from "../../lib/plan";
import type { Project, Ticket } from "../../lib/types";

/** Continues the project's ticket numbering, e.g. BIS-9 → BIS-10. */
export function nextTicketKey(project: Project): string {
  const fallback = project.name.replace(/[^A-Za-zÄÖÜäöü]/g, "").slice(0, 3).toUpperCase() || "ENS";
  let prefix = fallback;
  let max = 0;
  for (const t of project.tickets) {
    const m = /^(.*)-(\d+)$/.exec(t.key);
    if (!m) continue;
    prefix = m[1]!;
    max = Math.max(max, Number(m[2]));
  }
  return `${prefix}-${max + 1}`;
}

export function userTicket(project: Project, title: string, description: string): Ticket {
  return {
    id: uid(),
    key: nextTicketKey(project),
    title,
    description,
    role: "frontend",
    priority: "mittel",
    status: "backlog",
    createdBy: "user",
    dependsOn: [],
  };
}
