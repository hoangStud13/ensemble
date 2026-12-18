// Moves the people in the office. Every participant (agents + the human Team desk) sits at their desk; the
// server state decides what they show: typing with a step bubble while working, a question mark while waiting
// for a decision. When a real message event arrives the sender carries the ticket over to the receiver.
// Nothing here is random or scripted: no events, no errands. A small ticker pops legs; the view animates each
// leg with a linear CSS transition, so the tick rate only decides pose changes.
import { useEffect, useRef, useState } from "react";
import type { Facing, Pose } from "../../components/sprites/Character";
import { endpoint, isMessage, msgKind, type Live, type MsgKind } from "../board/live";
import { HUMAN, route, type OfficeLayout, type Pt, type Spot } from "./layout";

/** How long after a log message the sender still sets off with it */
const RECENT_MS = 8_000;
const MS_PER_TILE = 340;
const TICK_MS = 120;
const HOLD_MS = 2_600;

export type Tone = "work" | "ask" | MsgKind;

export interface Bubble {
  tone: Tone;
  key?: string;
  text: string;
}

export interface ActorView {
  /** feet position in tiles */
  x: number;
  y: number;
  pose: Pose;
  facing: Facing;
  /** duration of the current move in ms (0 = jump) */
  dur: number;
  bubble?: Bubble;
  /** ticket key carried on an errand */
  paper?: string;
}

type Leg =
  | { t: "go"; spot: Spot }
  | { t: "move"; to: Pt }
  | { t: "arrive"; spot: Spot }
  | { t: "paper"; key?: string }
  | { t: "hold"; ms: number; bubble: Bubble };

interface Actor {
  view: ActorView;
  at: Spot;
  until: number;
  legs: Leg[];
  paper?: string;
}

const BUBBLE_TEXT: Record<MsgKind, string> = {
  delegate: "zugewiesen",
  handoff: "an QA",
  return: "zurück an Dev",
  review: "an Team",
  answer: "Antwort",
  question: "Rückfrage",
};

/** Bubble text for a message between two participants. */
function messageBubble(live: Live, e: Live["events"][number]): Bubble {
  const kind = msgKind(live.team, e);
  return { tone: kind, key: live.tasks.find((t) => t.id === e.ticketId)?.key, text: BUBBLE_TEXT[kind] };
}

/** Where a participant belongs right now, and what it shows there: always the own desk. */
function base(live: Live, l: OfficeLayout, id: string): { spot: Spot; bubble?: Bubble } {
  const seat = l.seats.get(id)!;
  if (id === HUMAN) return { spot: seat };
  const a = live.team.find((x) => x.id === id);
  if (!a) return { spot: { ...seat, pose: "sit" } };
  const asking = live.decisions.some((d) => d.agentId === id && !d.answer);
  if (asking || a.status === "waiting") return { spot: { ...seat, pose: "sit" }, bubble: { tone: "ask", text: "?" } };
  if (a.status === "working") {
    const key = live.tasks.find((t) => t.id === a.ticketId)?.key;
    return { spot: seat, bubble: { tone: "work", key, text: a.step ?? "arbeitet" } };
  }
  // idle or done: sits quietly at the desk
  return { spot: { ...seat, pose: "sit" } };
}

const same = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;

function facingOf(from: Pt, to: Pt): Facing {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

function sameView(a: ActorView, b: ActorView) {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.pose === b.pose &&
    a.facing === b.facing &&
    a.paper === b.paper &&
    a.bubble?.text === b.bubble?.text &&
    a.bubble?.key === b.bubble?.key &&
    a.bubble?.tone === b.bubble?.tone
  );
}

export function useOfficeActors(live: Live, layout: OfficeLayout, reduced: boolean): Map<string, ActorView> {
  const liveRef = useRef(live);
  const layoutRef = useRef(layout);
  liveRef.current = live;
  layoutRef.current = layout;
  const actors = useRef(new Map<string, Actor>());
  const seen = useRef(new Set<string>());
  const [views, setViews] = useState(() => new Map<string, ActorView>());

  useEffect(() => {
    const tick = () => {
      const p = liveRef.current;
      const l = layoutRef.current;
      const now = Date.now();
      const map = actors.current;
      let changed = false;
      const ids = [HUMAN, ...p.team.map((a) => a.id)];

      for (const id of [...map.keys()]) if (!ids.includes(id)) (map.delete(id), (changed = true));

      // Desks move when agents are added or removed: jump everyone whose spot vanished.
      for (const id of ids) {
        const a = map.get(id);
        const seat = l.seats.get(id);
        if (!seat) continue;
        if (!a) {
          const b = base(p, l, id);
          map.set(id, {
            at: b.spot,
            until: 0,
            legs: [],
            view: { x: b.spot.pt[0], y: b.spot.pt[1], pose: b.spot.pose, facing: b.spot.facing, dur: 0, bubble: b.bubble },
          });
          changed = true;
        }
      }

      // New messages: the sender carries the ticket over to the receiver's desk.
      const errand = (fromId: string, toId: string, bubble: Bubble) => {
        const a = map.get(fromId);
        const target = l.visits.get(toId);
        if (!a || !target || fromId === toId) return;
        a.legs.push({ t: "paper", key: bubble.key ?? "" }, { t: "go", spot: target }, { t: "hold", ms: HOLD_MS, bubble }, { t: "paper" });
      };
      for (const e of p.events) {
        if (!isMessage(e) || seen.current.has(e.id)) continue;
        seen.current.add(e.id);
        if (now - e.at > RECENT_MS) continue;
        errand(endpoint(e.from), endpoint(e.to!), messageBubble(p, e));
      }
      for (const d of p.decisions) {
        if (d.answer || seen.current.has(d.id)) continue;
        seen.current.add(d.id);
        const key = p.tasks.find((t) => t.id === d.ticketId)?.key;
        errand(d.agentId, HUMAN, { tone: "question", key, text: "Rückfrage" });
      }

      for (const [id, a] of map) {
        if (now < a.until) continue;
        const prev = a.view;
        let next: ActorView = prev;
        for (let guard = 0; guard < 40; guard++) {
          const leg = a.legs.shift();
          if (!leg) {
            const b = base(p, l, id);
            if (!same(a.at.pt, b.spot.pt)) {
              a.legs.push({ t: "go", spot: b.spot });
              continue;
            }
            a.at = b.spot;
            next = { x: b.spot.pt[0], y: b.spot.pt[1], pose: b.spot.pose, facing: b.spot.facing, dur: 0, bubble: b.bubble };
            break;
          }
          if (leg.t === "paper") {
            a.paper = leg.key || undefined;
            continue;
          }
          if (leg.t === "go") {
            if (same(a.at.pt, leg.spot.pt)) {
              a.legs.unshift({ t: "arrive", spot: leg.spot });
              continue;
            }
            const pts = reduced ? [leg.spot.pt] : route(l, a.at, leg.spot);
            a.legs.unshift(...pts.map((to): Leg => ({ t: "move", to })), { t: "arrive", spot: leg.spot });
            continue;
          }
          if (leg.t === "move") {
            const from: Pt = [next.x, next.y];
            const dist = Math.abs(leg.to[0] - from[0]) + Math.abs(leg.to[1] - from[1]);
            const dur = reduced ? 0 : Math.round(dist * MS_PER_TILE);
            next = { x: leg.to[0], y: leg.to[1], pose: reduced ? "idle" : "walk", facing: facingOf(from, leg.to), dur, paper: a.paper };
            a.until = now + dur;
            if (dur > 0) break;
            continue;
          }
          if (leg.t === "arrive") {
            a.at = leg.spot;
            next = { x: leg.spot.pt[0], y: leg.spot.pt[1], pose: leg.spot.pose, facing: leg.spot.facing, dur: 0, paper: a.paper };
            continue;
          }
          // hold
          next = { ...next, pose: "idle", dur: 0, bubble: leg.bubble, paper: undefined };
          a.until = now + (reduced ? leg.ms * 1.5 : leg.ms);
          break;
        }
        if (!sameView(prev, next) || prev.dur !== next.dur) {
          a.view = next;
          changed = true;
        }
      }

      if (changed) setViews(new Map([...map].map(([id, a]) => [id, a.view])));
    };
    tick();
    const t = setInterval(tick, TICK_MS);
    return () => clearInterval(t);
  }, [reduced]);

  return views;
}
