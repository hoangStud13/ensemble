// The humans of a project: you, the project members, and colleagues who are online right now.
// Board, Orchestrator, Office and Preview read this so they all show the same people doing the same things.
//
// Sources: the project's members (seed/demo data), the live project room (one WebSocket per
// window, see features/presence) and, for demo members, a small simulation on a timer.
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { PeerInfo } from "../../../shared/protocol";
import { seedOf } from "../components/sprites/Character";
import { RoomContext, tabArea, tabOfArea, useRoom } from "../features/presence/usePresence";
import { useStore } from "./store";
import type { Member, Project } from "./types";

export type WorkspaceTab = "board" | "preview" | "brain" | "customer" | "log";

export interface TeamMember {
  id: string;
  name: string;
  /** avatar seed for <Character>/<PersonAvatar> */
  seed: number;
  /** cursor/presence color */
  color: string;
  /** the logged-in user */
  me: boolean;
  /** currently in the project (live presence, or simulated for demo members) */
  online: boolean;
  /** simulated colleague from the demo data, not a real connection */
  demo?: boolean;
  /** workspace tab the person is on */
  tab?: WorkspaceTab;
  /** what the person is doing, as a German i18n key, shown with t(activity, activityVars) */
  activity?: string;
  activityVars?: Record<string, string | number>;
  /** ticket the person is working on or looking at */
  ticketId?: string;
  /** job in the project as a German i18n key, e.g. "Product Owner" */
  title?: string;
  /** connected live through the project room (another browser window or user) */
  live?: boolean;
}

const TABS: WorkspaceTab[] = ["board", "preview", "brain", "customer", "log"];

/** What someone on a tab is doing, when nothing more specific is known (German i18n keys). */
const TAB_ACTIVITY: Record<WorkspaceTab, string> = {
  board: "ist im Board",
  preview: "ist in der Vorschau",
  brain: "liest im Second Brain",
  customer: "ist bei der Kundenkommunikation",
  log: "liest das Protokoll",
};

function asTab(id: string | null | undefined): WorkspaceTab {
  return TABS.includes(id as WorkspaceTab) ? (id as WorkspaceTab) : "board";
}

/** Workspace tab of the current hash route (#/p/<project>/<tab>). */
function useHashTab(): WorkspaceTab {
  const hash = useSyncExternalStore(
    (l) => {
      window.addEventListener("hashchange", l);
      return () => window.removeEventListener("hashchange", l);
    },
    () => location.hash,
  );
  return asTab(hash.split("/")[3]);
}

type Step = Pick<TeamMember, "tab" | "activity" | "activityVars" | "ticketId">;

/** Plausible things a simulated colleague does in the project, in this order. */
function demoScript(p: Project): Step[] {
  const steps: Step[] = [];
  const ui = p.tickets.find((x) => x.role === "frontend" && x.status === "doing") ?? p.tickets.find((x) => x.status === "doing");
  const question = p.questions.find((q) => !q.answer);
  const asked = question && p.tickets.find((x) => x.id === question.ticketId);
  const check = p.tickets.find((x) => x.status === "review" || x.status === "qa");
  const msg = p.customer.find((m) => !m.sentAt) ?? p.customer[0];
  const doc = p.brain.find((d) => d.decision) ?? p.brain[0];

  if (ui) steps.push({ tab: "preview", activity: "schaut sich {key} in der Vorschau an", activityVars: { key: ui.key }, ticketId: ui.id });
  if (asked) steps.push({ tab: "board", activity: "beantwortet die Rückfrage zu {key}", activityVars: { key: asked.key }, ticketId: asked.id });
  if (check) steps.push({ tab: "board", activity: "prüft {key} in der Freigabe", activityVars: { key: check.key }, ticketId: check.id });
  if (ui) steps.push({ tab: "preview", activity: "kommentiert {key} in der Vorschau", activityVars: { key: ui.key }, ticketId: ui.id });
  if (msg) steps.push({ tab: "customer", activity: "liest die Nachricht von {from}", activityVars: { from: msg.from } });
  if (doc) steps.push({ tab: "brain", activity: "liest „{doc}“ im Second Brain", activityVars: { doc: doc.title } });
  return steps.length ? steps : [{ tab: "board", activity: TAB_ACTIVITY.board }];
}

/** Time a simulated colleague spends on one step, ms. */
const DEMO_STEP_MS = 9000;

/** Index into the demo script, advancing on a timer while the workspace is open. */
function useDemoStep(active: boolean): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setStep((s) => s + 1), DEMO_STEP_MS);
    return () => window.clearInterval(id);
  }, [active]);
  return step;
}

/** What a live peer does, from the tab/view/area they announce in the room. */
function peerActivity(p: PeerInfo): Step {
  const tab = tabOfArea(p.area);
  if (tab) {
    const t = asTab(tab);
    return { tab: t, activity: TAB_ACTIVITY[t] };
  }
  return { tab: "preview", activity: "ist in der Vorschau ({view})", activityVars: { view: p.view === "backend" ? "Backend" : "Frontend" } };
}

function fromMember(m: Member): TeamMember {
  return { id: m.id, name: m.name, seed: seedOf(m.name), color: m.color, me: false, online: false, demo: m.demo, title: m.title };
}

const TeamContext = createContext<TeamMember[]>([]);

/** Provides the team for one project and opens its live room. Wraps the workspace (see WorkspacePage). */
export function TeamProvider({ project, me, children }: { project: Project; me: string; children: ReactNode }) {
  const { user } = useStore();
  const tab = useHashTab();
  const room = useRoom(`project-${project.id}`, me);
  const { setFocus } = room;
  const hasDemo = project.members.some((m) => m.demo);
  const step = useDemoStep(hasDemo);

  // Outside the Preview the tab is the focus; inside, the Preview announces view and element itself.
  useEffect(() => {
    if (tab !== "preview") setFocus("frontend", tabArea(tab));
  }, [tab, setFocus]);

  const selfStep: Step =
    tab === "preview"
      ? { tab, activity: "ist in der Vorschau ({view})", activityVars: { view: room.focus.view === "backend" ? "Backend" : "Frontend" } }
      : { tab, activity: TAB_ACTIVITY[tab] };
  const self: TeamMember = {
    id: "me",
    name: me,
    seed: user?.avatar ?? seedOf(me),
    color: room.self?.color ?? "#121a38",
    me: true,
    online: true,
    live: room.status === "online",
    ...selfStep,
  };

  const script = demoScript(project);
  const members = project.members.filter((m) => m.name !== me).map(fromMember);
  for (const m of members) if (m.demo) Object.assign(m, { online: true, ...script[step % script.length] });

  // Live peers: other windows and users in the project room. One entry per person name.
  for (const p of room.peers) {
    if (p.id === room.self?.id || p.name === me) continue;
    const live = { online: true, live: true, demo: false, ...peerActivity(p) };
    const known = members.find((m) => m.name === p.name);
    if (known) {
      Object.assign(known, { ...live, activityVars: live.activityVars, ticketId: undefined });
      continue;
    }
    members.push({ id: `peer-${p.id}`, name: p.name, seed: seedOf(p.name), color: p.color, me: false, ...live });
  }

  // Online first, then by name; you stay on top.
  members.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));

  return (
    <RoomContext.Provider value={room}>
      <TeamContext.Provider value={[self, ...members]}>{children}</TeamContext.Provider>
    </RoomContext.Provider>
  );
}

/** All humans of the current project; the logged-in user comes first. */
export function useTeam(): TeamMember[] {
  return useContext(TeamContext);
}
