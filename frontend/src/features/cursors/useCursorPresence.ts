import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, PeerInfo, ServerMessage } from "../../../../shared/protocol";
import { WS_URL } from "../../lib/config";

export type PresenceStatus = "connecting" | "online" | "full" | "offline";

/** Own cursor is sent at most ~30x per second; remote cursors are interpolated to the display rate. */
const SEND_INTERVAL_MS = 33;
/** Share of the remaining distance a remote cursor covers per 60 Hz frame. */
const SMOOTHING = 0.3;
const CLOSE_ROOM_FULL = 4001;

interface Track {
  /** target position (last value received), normalized 0..1 */
  tx: number;
  ty: number;
  /** drawn position, eased towards the target every frame */
  cx: number;
  cy: number;
  visible: boolean;
  el: HTMLElement | null;
}

/**
 * Live cursor presence for one room.
 *
 * Positions never go through React state: they live in a Map and are written straight to
 * the DOM (transform) from one requestAnimationFrame loop. React only re-renders when
 * someone joins or leaves.
 */
export function useCursorPresence(roomId: string) {
  const [status, setStatus] = useState<PresenceStatus>("connecting");
  const [self, setSelf] = useState<PeerInfo | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [max, setMax] = useState(5);
  const tracks = useRef(new Map<string, Track>());

  /** Ref callback for a remote cursor element. */
  const bindCursor = useCallback((id: string, el: HTMLElement | null) => {
    const track = tracks.current.get(id);
    if (track) track.el = el;
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let disposed = false;
    let full = false;
    let retry = 0;
    let retryTimer: number | undefined;
    let raf = 0;

    let lastPos: { x: number; y: number } | null = null;
    let pending: { x: number; y: number } | null = null;
    let lastSent = 0;
    let lastFrame = performance.now();

    const send = (msg: ClientMessage) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    };

    const upsert = (p: PeerInfo) => {
      const visible = p.x !== null && p.y !== null;
      tracks.current.set(p.id, {
        tx: p.x ?? 0,
        ty: p.y ?? 0,
        cx: p.x ?? 0,
        cy: p.y ?? 0,
        visible,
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
        case "welcome":
          tracks.current.clear();
          msg.peers.forEach(upsert);
          setSelf(msg.self);
          setPeers(msg.peers);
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
      const socket = new WebSocket(url);
      ws = socket;

      socket.onmessage = onMessage;
      socket.onopen = () => {
        pending = lastPos; // show our cursor right away, even before the next move
      };
      socket.onclose = (ev) => {
        if (ws !== socket) return;
        ws = null;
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

    const onPointerMove = (e: PointerEvent) => {
      lastPos = { x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight };
      pending = lastPos;
    };

    const onPointerGone = () => {
      if (!lastPos) return;
      lastPos = null;
      pending = null;
      send({ t: "hide" });
    };

    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) onPointerGone(); // left the window
    };

    const frame = (now: number) => {
      const dt = Math.min(100, now - lastFrame);
      lastFrame = now;

      if (pending && now - lastSent >= SEND_INTERVAL_MS && ws?.readyState === WebSocket.OPEN) {
        send({ t: "c", x: pending.x, y: pending.y });
        pending = null;
        lastSent = now;
      }

      const alpha = 1 - Math.pow(1 - SMOOTHING, dt / (1000 / 60));
      const w = window.innerWidth;
      const h = window.innerHeight;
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

      raf = requestAnimationFrame(frame);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("mouseout", onMouseOut);
    window.addEventListener("blur", onPointerGone);
    raf = requestAnimationFrame(frame);
    connect();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(retryTimer);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mouseout", onMouseOut);
      window.removeEventListener("blur", onPointerGone);
      const socket = ws;
      ws = null;
      socket?.close();
    };
  }, [roomId]);

  return { status, self, peers, max, bindCursor };
}
