import { useState, type DragEvent } from "react";

export const DRAG_TYPE = "text/plain";

/** Props for a draggable ticket. */
export function dragTicket(ticketId: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.setData(DRAG_TYPE, ticketId);
      e.dataTransfer.effectAllowed = "move";
    },
  };
}

/** Shared drop-target behaviour: highlight while dragging over, call onDrop with the ticket id. */
export function useDrop(onDrop: (ticketId: string) => void) {
  const [over, setOver] = useState(false);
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
