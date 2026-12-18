import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ClientMessage, CommentInfo, PeerInfo, ServerMessage, View } from "../../../../shared/protocol";
import { WS_URL } from "../../lib/config";

export type PresenceStatus = "connecting" | "online" | "full" | "offline";

/** Own cursor is sent at most ~30x per second; remote cursors are interpolated to the display rate. */
const SEND_INTERVAL_MS = 33;
/** Share of the remaining distance a remote cursor covers per 60 Hz frame. */
const SMOOTHING = 0.3;
const CLOSE_ROOM_FULL = 4001;
const ROOM_FULL_RETRY_MS = 5000;

/**
 * Outside the Preview, the workspace tab someone is on travels as the focus area "tab-<id>"
 * (the wire protocol only knows the two preview views). Preview areas never start with "tab-".
 */
const TAB_AREA = "tab-";

/** Workspace tab encoded in a peer's focus area, or null when the peer is in the Preview. */
export function tabOfArea(area: string | null): string | null {
  return area?.startsWith(TAB_AREA) ? area.slice(TAB_AREA.length) : null;
}

export function tabArea(tab: string): string {
  return TAB_AREA + tab;
}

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

export interface Focus {
  view: View;
  area: string | null;
}

/**
 * One WebSocket connection to the project room, opened once for the whole workspace (TeamProvider).
 * Knows who is in the room, what they look at, and the comments. Cursor positions never go through
 * React state: they are kept in `tracks` and drawn by usePresence in the Preview.
 */
export function useRoom(roomId: string, name: string) {
  const [status, setStatus] = useState<PresenceStatus>("connecting");
  const [self, setSelf] = useState<PeerInfo | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [comments, setComments] = useState<CommentInfo[]>([]);
  const [max, setMax] = useState(5);
  const [focus, setFocusState] = useState<Focus>({ view: "frontend", area: null });

  const tracks = useRef(new Map<string, Track>());
  const wsRef = useRef<WebSocket | null>(null);
  const focusRef = useRef<Focus>(focus);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  /** Tells the room where you are; resent after every reconnect. */
  const setFocus = useCallback(
    (view: View, area: string | null) => {
      const prev = focusRef.current;
      if (prev.view === view && prev.area === area) return;
      focusRef.current = { view, area };
      setFocusState(focusRef.current);
      send({ t: "focus", view, area });
    },
    [send],
  );

  useEffect(() => {
    let disposed = false;
    let full = false;
    let retry = 0;
    let retryTimer: number | undefined;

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
      setStatus((s) => (s === "full" ? s : "connecting"));
      const url = new URL(WS_URL);
      url.searchParams.set("room", roomId);
      url.searchParams.set("name", name);
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onmessage = onMessage;
      socket.onopen = () => {
        socket.send(JSON.stringify({ t: "focus", ...focusRef.current } satisfies ClientMessage));
      };
      socket.onclose = (ev) => {
        if (wsRef.current !== socket) return;
        wsRef.current = null;
        tracks.current.clear();
        setPeers([]);
        setSelf(null);
        if (disposed) return;
        if (full || ev.code === CLOSE_ROOM_FULL) {
          // Someone may leave soon: try again now and then, the others keep seeing us as gone.
          full = false;
          setStatus("full");
          retryTimer = window.setTimeout(connect, ROOM_FULL_RETRY_MS);
          return;
        }
        setStatus("offline");
        retryTimer = window.setTimeout(connect, Math.min(10_000, 500 * 2 ** retry++));
      };
    };

    connect();
    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      const socket = wsRef.current;
      wsRef.current = null;
      socket?.close();
    };
  }, [roomId, name]);

  return { status, self, peers, comments, max, focus, send, setFocus, tracks };
}

export type Room = ReturnType<typeof useRoom>;

export const RoomContext = createContext<Room | null>(null);

/** The project room of the workspace (opened by TeamProvider). */
export function useRoomContext(): Room {
  const room = useContext(RoomContext);
  if (!room) throw new Error("useRoomContext outside TeamProvider");
  return room;
}

/**
 * Live presence in the Preview (F03): draws the others' cursors, sends your own cursor and
 * what you point at, comments. Uses the workspace's room connection, so there is one peer per window.
 *
 * Cursors are written straight to the DOM from one requestAnimationFrame loop, relative to the
 * element in `stageRef`. Pointing at an element with `data-area` inside `canvasRef` tells the
 * others what you work on.
 */
export function usePresence({ view }: { view: View }) {
  const room = useRoomContext();
  const { send, setFocus, tracks } = room;
  const [myArea, setMyArea] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  const areaRef = useRef<string | null>(null);

  /** Ref callback for a remote cursor element. */
  const bindCursor = useCallback(
    (id: string, el: HTMLElement | null) => {
      const track = tracks.current.get(id);
      if (track) track.el = el;
    },
    [tracks],
  );

  const sendComment = useCallback(
    (area: string, text: string) => send({ t: "comment", view: viewRef.current, area, text }),
    [send],
  );

  // Switching between frontend and backend (or opening the Preview): hide the cursor, announce the view.
  useEffect(() => {
    viewRef.current = view;
    areaRef.current = null;
    setMyArea(null);
    send({ t: "hide" });
    setFocus(view, null);
  }, [view, send, setFocus]);

  useEffect(() => {
    let raf = 0;
    let lastPos: { x: number; y: number } | null = null;
    let pending: { x: number; y: number } | null = null;
    let lastSent = 0;
    let lastFrame = performance.now();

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
      // Normalized to the unscaled stage, so zoom and pan of the flow diagram do not matter.
      lastPos = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      pending = lastPos;

      // What you point at is what you work on. It stays until you point at something else.
      const area = target.closest("[data-area]")?.getAttribute("data-area") ?? null;
      if (area && area !== areaRef.current) {
        areaRef.current = area;
        setMyArea(area);
        setFocus(viewRef.current, area);
      }
    };

    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) pointerGone(); // left the window
    };

    const frame = (now: number) => {
      const dt = Math.min(100, now - lastFrame);
      lastFrame = now;

      if (pending && now - lastSent >= SEND_INTERVAL_MS) {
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

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mouseout", onMouseOut);
      window.removeEventListener("blur", pointerGone);
      send({ t: "hide" });
    };
  }, [send, setFocus, tracks]);

  // Peers that are in the Preview (the others are on another workspace tab).
  const peers = room.peers.filter((p) => tabOfArea(p.area) === null);

  return {
    status: room.status,
    self: room.self,
    peers,
    comments: room.comments,
    max: room.max,
    myArea,
    bindCursor,
    sendComment,
    stageRef,
    canvasRef,
  };
}

export type Presence = ReturnType<typeof usePresence>;
