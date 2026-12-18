// Zoom and pan for a fixed-size canvas inside a viewport: Ctrl/⌘+wheel and pinch zoom around the cursor,
// wheel or dragging empty space pans, fit() scales the whole canvas into view (never above 100 %).
import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

export interface ZoomView {
  k: number;
  x: number;
  y: number;
}

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 2;
const clamp = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** Space kept free around the fitted canvas (for floating controls). */
export interface FitPadding {
  top: number;
  bottom: number;
  side: number;
}

/** `noPan`: selector of elements where a press must not start panning (nodes, controls, draggable chips). */
export function useZoomPan(width: number, height: number, pad: FitPadding, noPan: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<ZoomView>({ k: 1, x: 0, y: 0 });
  /** true once the user zoomed or panned: then resizes no longer refit */
  const manual = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: ZoomView; x: number; y: number; dist: number } | null>(null);

  const fitted = useCallback(
    (w: number, h: number): ZoomView => {
      const k = clamp(Math.min(1, (w - 2 * pad.side) / width, (h - pad.top - pad.bottom) / height));
      return { k, x: (w - width * k) / 2, y: pad.top + Math.max(0, (h - pad.top - pad.bottom - height * k) / 2) };
    },
    [width, height, pad.top, pad.bottom, pad.side],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!manual.current && size.w > 0) setView(fitted(size.w, size.h));
  }, [size, fitted]);

  /** Zoom by `factor` keeping the point (cx, cy) of the viewport in place. */
  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    manual.current = true;
    setView((v) => {
      const k = clamp(v.k * factor);
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  }, []);

  const zoomBy = (factor: number) => zoomAt(factor, size.w / 2, size.h / 2);
  const fit = () => {
    manual.current = false;
    setView(fitted(size.w, size.h));
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        zoomAt(Math.exp(-e.deltaY * unit * 0.002), e.clientX - r.left, e.clientY - r.top);
      } else {
        manual.current = true;
        setView((v) => ({ ...v, x: v.x - e.deltaX * unit, y: v.y - e.deltaY * unit }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const startGesture = (v: ZoomView) => {
    const ps = [...pointers.current.values()];
    const x = ps.reduce((s, p) => s + p.x, 0) / ps.length;
    const y = ps.reduce((s, p) => s + p.y, 0) / ps.length;
    const dist = ps.length > 1 ? Math.hypot(ps[0]!.x - ps[1]!.x, ps[0]!.y - ps[1]!.y) : 0;
    gesture.current = { view: v, x, y, dist };
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if ((e.target as Element).closest(noPan)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, local(e));
      startGesture(view);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (!pointers.current.has(e.pointerId) || !gesture.current) return;
      pointers.current.set(e.pointerId, local(e));
      const g = gesture.current;
      const ps = [...pointers.current.values()];
      const x = ps.reduce((s, p) => s + p.x, 0) / ps.length;
      const y = ps.reduce((s, p) => s + p.y, 0) / ps.length;
      manual.current = true;
      if (ps.length > 1 && g.dist > 0) {
        const k = clamp(g.view.k * (Math.hypot(ps[0]!.x - ps[1]!.x, ps[0]!.y - ps[1]!.y) / g.dist));
        const f = k / g.view.k;
        setView({ k, x: x - (g.x - g.view.x) * f, y: y - (g.y - g.view.y) * f });
      } else {
        setView({ ...g.view, x: g.view.x + x - g.x, y: g.view.y + y - g.y });
      }
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      if (!pointers.current.delete(e.pointerId)) return;
      if (pointers.current.size) startGesture(view);
      else gesture.current = null;
    },
    onPointerCancel: (e: PointerEvent<HTMLDivElement>) => {
      pointers.current.delete(e.pointerId);
      if (!pointers.current.size) gesture.current = null;
    },
    onDoubleClick: (e: MouseEvent<HTMLDivElement>) => {
      if (!(e.target as Element).closest(noPan)) fit();
    },
  };

  return { ref, view, zoomBy, fit, handlers };
}
