import { useState, type DragEvent } from "react";

export const DRAG_TYPE = "text/plain";

/** Props for a draggable ticket; not draggable while the server locks ticket changes. */
export function dragTicket(ticketId: string, enabled = true) {
  if (!enabled) return { draggable: false as const };
  return {
    draggable: true as const,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.setData(DRAG_TYPE, ticketId);
      e.dataTransfer.effectAllowed = "move";
    },
  };
}

/** Shared drop-target behaviour: highlight while dragging over, call onDrop with the ticket id. */
export function useDrop(onDrop: (ticketId: string) => void, enabled = true) {
  const [over, setOver] = useState(false);
  if (!enabled) return { over: false, props: {} };
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        // ignore leaving into a child element
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (id) onDrop(id);
      },
    },
  };
}
