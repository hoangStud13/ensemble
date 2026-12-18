// The humans of a project: you and the other project members.
// Board, Orchestrator, Office and Preview read this so they all show the same people.
//
// Source: the project members of the server state, with `online` from the open event streams
// (see lib/build.tsx). The server does not share which tab somebody is on, so only your own
// entry carries an activity; colleagues are shown as online or offline.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { seedOf } from "../components/sprites/Character";
import type { Project } from "./types";

export type WorkspaceTab = "board" | "preview" | "brain" | "customer" | "log";

export interface TeamMember {
  /** user id on the server */
  id: string;
  name: string;
  /** avatar seed for <Character>/<PersonAvatar> */
  seed: number;
  /** presence color */
  color: string;
  /** the logged-in user */
  me: boolean;
  /** connected to the project right now */
  online: boolean;
  /** simulated colleague (not used with server data; kept for the views that check it) */
  demo?: boolean;
  /** workspace tab the person is on (known for yourself only) */
  tab?: WorkspaceTab;
  /** what the person is doing, as a German i18n key, shown with t(activity, activityVars) */
  activity?: string;
  activityVars?: Record<string, string | number>;
  /** ticket the person is working on or looking at */
  ticketId?: string;
  /** job in the project as a German i18n key, e.g. "Inhaber" */
  title?: string;
  /** connected live through the project's event stream */
  live?: boolean;
}

const TABS: WorkspaceTab[] = ["board", "preview", "brain", "customer", "log"];

/** What someone on a tab is doing (German i18n keys). */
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

const TeamContext = createContext<TeamMember[]>([]);

/** Provides the team of one project. Wraps the workspace (see WorkspacePage). */
export function TeamProvider({ project, meId, children }: { project: Project; meId: string; children: ReactNode }) {
  const tab = useHashTab();
  const team = useMemo(() => {
    const all: TeamMember[] = project.members.map((m) => {
      const me = m.id === meId;
      return {
        id: m.id,
        name: m.name,
        seed: m.avatar ?? seedOf(m.name),
        color: m.color,
        me,
        online: me || Boolean(m.online),
        live: me || Boolean(m.online),
        title: m.title ?? (m.role === "owner" ? "Inhaber" : undefined),
        ...(me ? { tab, activity: TAB_ACTIVITY[tab] } : {}),
      };
    });
    // You first, then online colleagues, then by name.
    return all.sort((a, b) => Number(b.me) - Number(a.me) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  }, [project.members, meId, tab]);
  return <TeamContext.Provider value={team}>{children}</TeamContext.Provider>;
}

/** All humans of the current project; the logged-in user comes first. */
export function useTeam(): TeamMember[] {
  return useContext(TeamContext);
}
