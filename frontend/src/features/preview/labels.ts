import type { View } from "../../../../shared/protocol";
import type { Role } from "../../lib/types";
import { ELEMENT_LABEL, type ElementId } from "./BookingDemo";
import { NODE_LABEL } from "./flow";

export const VIEW_LABEL: Record<View, string> = { frontend: "Frontend", backend: "Backend" };

/** Where in the page each role is currently working (frontend view). */
export const ROLE_ELEMENT: Record<Role, ElementId> = {
  pm: "header",
  frontend: "guests",
  backend: "submit",
  qa: "hint",
};

/** Human-readable name of an element or flow node someone points at. */
export function areaLabel(view: View, area: string | null): string | null {
  if (!area) return null;
  const labels: Record<string, string> = view === "frontend" ? ELEMENT_LABEL : NODE_LABEL;
  return labels[area] ?? area;
}

export function clock(at: number): string {
  return new Date(at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" });
}
