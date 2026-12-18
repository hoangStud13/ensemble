import type { View } from "../../../../shared/protocol";
import { getLang, translate } from "../../lib/i18n";
import type { Role } from "../../lib/types";
import { ELEMENT_LABEL, type ElementId } from "./BookingDemo";
import { nodeLabel, type NodeId } from "./flow";

export const VIEW_LABEL: Record<View, string> = { frontend: "Frontend", backend: "Backend" };

/** Where in the page each role is currently working (frontend view). */
export const ROLE_ELEMENT: Record<Role, ElementId> = {
  pm: "header",
  frontend: "guests",
  backend: "submit",
  qa: "hint",
};

/** Name of a page element in the active language. */
export function elementLabel(id: ElementId): string {
  return translate(ELEMENT_LABEL[id]);
}

/** Human-readable name of an element or flow node someone points at. */
export function areaLabel(view: View, area: string | null): string | null {
  if (!area) return null;
  if (view === "frontend") return area in ELEMENT_LABEL ? elementLabel(area as ElementId) : area;
  return nodeLabel(area as NodeId);
}

/** Locale for times and dates of our UI. */
export function locale(): string {
  return getLang() === "en" ? "en-GB" : "de-AT";
}

export function clock(at: number): string {
  return new Date(at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
}
