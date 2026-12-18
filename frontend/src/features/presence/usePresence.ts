import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, CommentInfo, PeerInfo, ServerMessage, View } from "../../../../shared/protocol";
import { WS_URL } from "../../lib/config";

export type PresenceStatus = "connecting" | "online" | "full" | "offline";

/** Own cursor is sent at most ~30x per second; remote cursors are interpolated to the display rate. */
const SEND_INTERVAL_MS = 33;
/** Share of the remaining distance a remote cursor covers per 60 Hz frame. */
const SMOOTHING = 0.3;
const CLOSE_ROOM_FULL = 4001;

interface Track {
  /** target position (last value received), relative to the stage */
  tx: number;
  ty: number;
  /** drawn position, eased towards the target every frame */
  cx: number;
  cy: number;
  visible: boolean;
  el: HTMLElement | null;
}

interface Options {
  roomId: string;
  name: string;
  view: View;
}

/**
 * Live presence for one room (F03): cursors, who looks at which view and element, comments.
 *
 * Cursor positions never go through React state: they live in a Map and are written straight
 * to the DOM from one requestAnimationFrame loop, relative to the element in `stageRef`.
 * Pointing at an element with `data-area` inside `canvasRef` tells the others what you work on.
 */
export function usePresence({ roomId, name, view }: Options) {
  const [status, setStatus] = useState<PresenceStatus>("connecting");
  const [self, setSelf] = useState<PeerInfo | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [comments, setComments] = useState<CommentInfo[]>([]);
  const [max, setMax] = useState(5);
  const [myArea, setMyArea] = useState<string | null>(null);

  const tracks = useRef(new Map<string, Track>());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const viewRef = useRef(view);
  const areaRef = useRef<string | null>(null);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  /** Ref callback for a remote cursor element. */
  const bindCursor = useCallback((id: string, el: HTMLElement | null) => {
    const track = tracks.current.get(id);
    if (track) track.el = el;
  }, []);

  const sendComment = useCallback(
    (area: string, text: string) => send({ t: "comment", view: viewRef.current, area, text }),
    [send],
  );

  // Switching between frontend and backend: hide the cursor there, announce the new view.
  useEffect(() => {
    viewRef.current = view;
    areaRef.current = null;
    setMyArea(null);
    send({ t: "hide" });
    send({ t: "focus", view, area: null });
  }, [view, send]);

  useEffect(() => {
    let disposed = false;
    let full = false;
    let retry = 0;
    let retryTimer: number | undefined;
    let raf = 0;

    let lastPos: { x: number; y: number } | null = null;
    let pending: { x: number; y: number } | null = null;
    let lastSent = 0;
    let lastFrame = performance.now();

    const upsert = (p: PeerInfo) => {
      tracks.current.set(p.id, {
        tx: p.x ?? 0,
        ty: p.y ?? 0,
        cx: p.x ?? 0,
        cy: p.y ?? 0,
        visible: p.x !== null && p.y !== null,
        el: tracks.current.get(p.id)?.el ?? null,
      });
    };

    const onMessage = (ev: MessageEvent<string>) => {
      const msg = JSON.parse(ev.data) as ServerMessage;
      switch (msg.t) {
        case "c": {
          const track = tracks.current.get(msg.id);
          if (!track) return;
          if (!track.visible) {
            // Reappearing: jump to the new spot instead of gliding from the old one.
            track.cx = msg.x;
            track.cy = msg.y;
            track.visible = true;
          }
          track.tx = msg.x;
          track.ty = msg.y;
          return;
        }
        case "hide": {
          const track = tracks.current.get(msg.id);
          if (track) track.visible = false;
          return;
        }
        case "focus":
          setPeers((ps) => ps.map((p) => (p.id === msg.id ? { ...p, view: msg.view, area: msg.area } : p)));
          return;
        case "comment":
          setComments((cs) => [...cs, msg.comment]);
          return;
        case "welcome":
          tracks.current.clear();
          msg.peers.forEach(upsert);
          setSelf(msg.self);
          setPeers(msg.peers);
          setComments(msg.comments);
          setMax(msg.max);
          setStatus("online");
          retry = 0;
          return;
        case "join":
          upsert(msg.peer);
          setPeers((ps) => [...ps.filter((p) => p.id !== msg.peer.id), msg.peer]);
          return;
        case "leave":
          tracks.current.delete(msg.id);
          setPeers((ps) => ps.filter((p) => p.id !== msg.id));
          return;
        case "full":
          full = true;
          setMax(msg.max);
          setStatus("full");
          return;
      }
    };

    const connect = () => {
      setStatus("connecting");
      const url = new URL(WS_URL);
      url.searchParams.set("room", roomId);
      url.searchParams.set("name", name);
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onmessage = onMessage;
      socket.onopen = () => {
        socket.send(JSON.stringify({ t: "focus", view: viewRef.current, area: areaRef.current } satisfies ClientMessage));
        pending = lastPos; // show our cursor right away, even before the next move
      };
      socket.onclose = (ev) => {
        if (wsRef.current !== socket) return;
        wsRef.current = null;
        tracks.current.clear();
        setPeers([]);
        setSelf(null);
        if (disposed) return;
        if (full || ev.code === CLOSE_ROOM_FULL) {
          setStatus("full");
          return;
        }
        setStatus("offline");
        retryTimer = window.setTimeout(connect, Math.min(10_000, 500 * 2 ** retry++));
      };
    };

    const pointerGone = () => {
      if (!lastPos) return;
      lastPos = null;
      pending = null;
      send({ t: "hide" });
    };

    const onPointerMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      const canvas = canvasRef.current;
      const target = e.target instanceof Element ? e.target : null;
      if (!stage || !canvas || !target || !canvas.contains(target)) {
        pointerGone();
        return;
      }
      const r = stage.getBoundingClientRect();
      lastPos = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      pending = lastPos;

      // What you point at is what you work on. It stays until you point at something else.
      const area = target.closest("[data-area]")?.getAttribute("data-area") ?? null;
      if (area && area !== areaRef.current) {
        areaRef.current = area;
        setMyArea(area);
        send({ t: "focus", view: viewRef.current, area });
      }
    };

    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) pointerGone(); // left the window
    };

    const frame = (now: number) => {
      const dt = Math.min(100, now - lastFrame);
      lastFrame = now;

      if (pending && now - lastSent >= SEND_INTERVAL_MS && wsRef.current?.readyState === WebSocket.OPEN) {
        send({ t: "c", x: pending.x, y: pending.y });
        pending = null;
        lastSent = now;
      }

      const stage = stageRef.current;
      if (stage) {
        const alpha = 1 - Math.pow(1 - SMOOTHING, dt / (1000 / 60));
        const w = stage.offsetWidth;
        const h = stage.offsetHeight;
        for (const track of tracks.current.values()) {
          const el = track.el;
          if (!el) continue;
          if (!track.visible) {
            el.style.opacity = "0";
            continue;
          }
          track.cx += (track.tx - track.cx) * alpha;
          track.cy += (track.ty - track.cy) * alpha;
          el.style.opacity = "1";
          el.style.transform = `translate3d(${track.cx * w}px, ${track.cy * h}px, 0)`;
        }
      }

      raf = requestAnimationFrame(frame);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("mouseout", onMouseOut);
    window.addEventListener("blur", pointerGone);
    raf = requestAnimationFrame(frame);
    connect();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(retryTimer);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mouseout", onMouseOut);
      window.removeEventListener("blur", pointerGone);
      const socket = wsRef.current;
      wsRef.current = null;
      socket?.close();
    };
  }, [roomId, name, send]);

  return { status, self, peers, comments, max, myArea, bindCursor, sendComment, stageRef, canvasRef };
}

export type Presence = ReturnType<typeof usePresence>;
