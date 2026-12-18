// Messages between the app and the inspector script the server adds to every built page
// (backend/src/build/inspector.ts). The page runs in a sandboxed frame, so this is the only channel.

/** One section of the page (header, nav, section, form …), in document order. */
export interface OutlineItem {
  id: number;
  label: string;
  tag: string;
  /** Nesting below other sections, 0 = top level */
  depth: number;
}

/** The element a person picked in the page. */
export interface Selection {
  /** Outline id of the section around it, -1 when it is in none */
  id: number;
  label: string;
  section: string;
  page: string;
}

export interface FocusRequest {
  id: number;
  /** Changes with every request, so the same section can be focused twice */
  n: number;
}

/** Where a note belongs, written in front of its text so people and agents know what is meant. */
export function selectionPrefix(s: Selection): string {
  const parts = [s.page, s.section, s.label].filter((p, i, all) => p && all.indexOf(p) === i);
  return `[${parts.join(" › ")}] `;
}

function isOutlineItem(v: unknown): v is OutlineItem {
  const o = v as OutlineItem;
  return Boolean(o) && typeof o.id === "number" && typeof o.label === "string" && typeof o.tag === "string" && typeof o.depth === "number";
}

export type InspectorMessage = { type: "outline"; page: string; items: OutlineItem[] } | { type: "select"; selection: Selection | null };

/** Reads a message from the frame; anything that does not fit the protocol is dropped. */
export function parseInspectorMessage(data: unknown): InspectorMessage | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.type === "ensemble:outline" && typeof d.page === "string" && Array.isArray(d.items)) {
    return { type: "outline", page: d.page.slice(0, 120), items: d.items.filter(isOutlineItem).slice(0, 80).map((i) => ({ ...i, label: i.label.slice(0, 80) })) };
  }
  if (d.type === "ensemble:select") {
    const s = d.selection as Selection | null;
    if (!s) return { type: "select", selection: null };
    if (typeof s.id !== "number" || typeof s.label !== "string" || typeof s.section !== "string" || typeof s.page !== "string") return null;
    return { type: "select", selection: { id: s.id, label: s.label.slice(0, 80), section: s.section.slice(0, 80), page: s.page.slice(0, 120) } };
  }
  return null;
}
