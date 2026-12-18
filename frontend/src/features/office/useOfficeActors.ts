// Moves the people in the office. Every participant (agents + the human Team desk) has a base place derived
// from the project state (desk while working/waiting, a hangout spot while idle) and a queue of legs for
// errands: carrying a ticket to another desk when a message appears in the log. A small ticker pops legs;
// the view animates each leg with a linear CSS transition, so the tick rate only decides pose changes.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Facing, Pose } from "../../components/sprites/Character";
import { translate } from "../../lib/i18n";
import type { LogEntry, Project } from "../../lib/types";
import { HUMAN, route, type OfficeLayout, type Pt, type Spot } from "./layout";

/** How long after a log message the sender still sets off with it */
const RECENT_MS = 8_000;
const MS_PER_TILE = 340;
const TICK_MS = 120;
const HOLD_MS = 2_600;

export type Tone = "work" | "ask" | "delegate" | "handoff" | "return" | "review" | "answer" | "question" | "human" | "approve" | "ping";

export interface Bubble {
  tone: Tone;
  key?: string;
  /** German i18n key (shown with t(text, vars)); for "work" the agent's step as is */
  text: string;
  vars?: Record<string, string | number>;
}

/** A human in the office: me (actor HUMAN) or an online colleague (actor colleagueActor(id)). */
export interface HumanActor {
  actor: string;
  name: string;
  /** German i18n key of what the person is doing */
  activity?: string;
  vars?: Record<string, string | number>;
  ticketId?: string;
}

export type Poke = (from: string, to: string, bubble: Bubble) => void;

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
  idleSpot?: number;
  wanderAt: number;
}

const ticketKeyIn = (text: string) => /\b[A-ZÄÖÜ]{2,}-\d+\b/.exec(text)?.[0];

/** Bubble text for a message between two participants. */
export function messageBubble(p: Project, e: LogEntry): Bubble {
  const key = ticketKeyIn(e.text);
  const from = p.agents.find((a) => a.id === e.from);
  const to = p.agents.find((a) => a.id === e.to);
  if (e.kind === "antwort") return { tone: "answer", key, text: "Antwort" };
  if (e.to === HUMAN) return { tone: "review", key, text: "zur Freigabe" };
  if (/zurückgegeben|sent back/.test(e.text)) return { tone: "return", key, text: "Test fehlgeschlagen" };
  if (to?.role === "qa" && from && from.role !== "pm") return { tone: "handoff", key, text: "an QA" };
  return { tone: "delegate", key, text: "zugewiesen" };
}

/** Where a participant belongs right now, and what it shows there. */
function base(p: Project, l: OfficeLayout, id: string, actor: Actor | undefined, now: number, taken: Set<number>, humans: HumanActor[]) {
  const seat = l.seats.get(id)!;
  if (id === HUMAN) return { spot: seat, bubble: undefined, idleSpot: undefined };
  const human = humans.find((h) => h.actor === id);
  if (human) {
    const bubble: Bubble | undefined = human.activity ? { tone: "human", text: human.activity, vars: human.vars } : undefined;
    // looking over the shoulder of the agent that works on the person's ticket
    const agent = human.ticketId ? p.agents.find((a) => a.ticketId === human.ticketId && a.status !== "idle") : undefined;
    const visit = agent && l.visits.get(agent.id);
    return { spot: visit ?? seat, bubble, idleSpot: undefined };
  }
  const a = p.agents.find((x) => x.id === id);
  if (!a) return { spot: seat, bubble: undefined, idleSpot: undefined };
  const asking = p.questions.some((q) => q.agentId === id && !q.answer);
  if (asking || a.status === "waiting") return { spot: { ...seat, pose: "sit" as const }, bubble: { tone: "ask" as const, text: "?" }, idleSpot: undefined };
  if (a.status === "blocked") return { spot: { ...seat, pose: "sit" as const }, bubble: { tone: "return" as const, text: "blockiert" }, idleSpot: undefined };
  if (a.status === "working") {
    const key = p.tickets.find((t) => t.id === a.ticketId)?.key;
    return { spot: seat, bubble: { tone: "work" as const, key, text: a.step ?? translate("arbeitet") }, idleSpot: undefined };
  }
  // idle: keep the hangout spot, now and then wander to another free one
  let idx = actor?.idleSpot;
  if (idx === undefined || (actor && now > actor.wanderAt && Math.random() < 0.5)) {
    const free = l.idle.map((_, i) => i).filter((i) => !taken.has(i) && i !== idx);
    idx = free.length ? free[Math.floor(Math.random() * Math.min(free.length, 6))]! : idx ?? 0;
  }
  return { spot: l.idle[idx] ?? seat, bubble: undefined, idleSpot: idx };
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
    a.bubble?.tone === b.bubble?.tone &&
    JSON.stringify(a.bubble?.vars) === JSON.stringify(b.bubble?.vars)
  );
}

export function useOfficeActors(
  project: Project,
  layout: OfficeLayout,
  reduced: boolean,
  humans: HumanActor[],
): { views: Map<string, ActorView>; poke: Poke } {
  const projectRef = useRef(project);
  const layoutRef = useRef(layout);
  const humansRef = useRef(humans);
  projectRef.current = project;
  layoutRef.current = layout;
  humansRef.current = humans;
  const actors = useRef(new Map<string, Actor>());
  const seen = useRef(new Set<string>());
  const [views, setViews] = useState(() => new Map<string, ActorView>());

  /** Walk `from` over to `to`'s desk and show a bubble there (feedback for actions in the office). */
  const poke = useCallback<Poke>((from, to, bubble) => {
    const a = actors.current.get(from);
    const target = layoutRef.current.visits.get(to);
    if (!a || !target || from === to) return;
    a.legs.push({ t: "go", spot: target }, { t: "hold", ms: HOLD_MS, bubble });
  }, []);

  useEffect(() => {
    const tick = () => {
      const p = projectRef.current;
      const l = layoutRef.current;
      const hs = humansRef.current;
      const now = Date.now();
      const map = actors.current;
      let changed = false;
      const ids = [...hs.map((h) => h.actor), ...p.agents.map((a) => a.id)];
      // log entries name humans by display name
      const byName = new Map(hs.map((h) => [h.name, h.actor]));
      const actorOf = (id: string, who: string) => (id === HUMAN ? byName.get(who) : id);

      for (const id of [...map.keys()]) if (!ids.includes(id)) (map.delete(id), (changed = true));

      // Desks move when agents are added or removed: jump everyone whose spot vanished.
      for (const id of ids) {
        const a = map.get(id);
        const seat = l.seats.get(id);
        if (!seat) continue;
        if (!a) {
          const taken = new Set([...map.values()].map((x) => x.idleSpot).filter((x): x is number => x !== undefined));
          const b = base(p, l, id, undefined, now, taken, hs);
          map.set(id, {
            at: b.spot,
            until: 0,
            legs: [],
            idleSpot: b.idleSpot,
            wanderAt: now + 12_000 + Math.random() * 20_000,
            view: { x: b.spot.pt[0], y: b.spot.pt[1], pose: b.spot.pose, facing: b.spot.facing, dur: 0, bubble: b.bubble },
          });
          changed = true;
        }
      }

      // New messages: the sender carries the ticket over to the receiver's desk.
      const errand = (fromId: string | undefined, toId: string | undefined, bubble: Bubble) => {
        const a = fromId && map.get(fromId);
        const target = toId && l.visits.get(toId);
        if (!a || !target || fromId === toId) return;
        a.legs.push({ t: "paper", key: bubble.key ?? "" }, { t: "go", spot: target }, { t: "hold", ms: HOLD_MS, bubble }, { t: "paper" });
      };
      p.log.forEach((e, i) => {
        if (seen.current.has(e.id)) return;
        seen.current.add(e.id);
        if (now - e.at > RECENT_MS) return;
        if (e.from && e.to) {
          errand(actorOf(e.from, e.who), actorOf(e.to, e.who), messageBubble(p, e));
          return;
        }
        // approval or fix request: the person brings the verdict to the agent that handed the ticket in
        if (e.kind !== "freigabe") return;
        const key = ticketKeyIn(e.text);
        const t = key ? p.tickets.find((x) => x.key === key) : undefined;
        if (!t) return;
        const handedIn = p.log.slice(0, i).reverse().find((x) => x.to === HUMAN && x.from && x.text.includes(t.key))?.from;
        const agent = handedIn ?? (t.assignee?.kind === "agent" ? t.assignee.id : undefined);
        const bubble: Bubble = t.status === "done" ? { tone: "approve", key, text: "freigegeben" } : { tone: "return", key, text: "Korrektur" };
        errand(byName.get(e.who), agent, bubble);
      });
      for (const q of p.questions) {
        if (q.answer || seen.current.has(q.id)) continue;
        seen.current.add(q.id);
        const key = p.tickets.find((t) => t.id === q.ticketId)?.key;
        errand(q.agentId, HUMAN, { tone: "question", key, text: "Rückfrage" });
      }

      for (const [id, a] of map) {
        if (now < a.until) continue;
        const prev = a.view;
        let next: ActorView = prev;
        for (let guard = 0; guard < 40; guard++) {
          const leg = a.legs.shift();
          if (!leg) {
            const taken = new Set(
              [...map.entries()].filter(([o, x]) => o !== id && x.idleSpot !== undefined).map(([, x]) => x.idleSpot!),
            );
            const b = base(p, l, id, a, now, taken, hs);
            if (b.idleSpot !== a.idleSpot) {
              a.idleSpot = b.idleSpot;
              a.wanderAt = now + 14_000 + Math.random() * 22_000;
            }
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

  return { views, poke };
}
