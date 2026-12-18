// Local app state, persisted in localStorage. The backend will later sync this in real time (F03).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { demoProject, upgradeDemo } from "../demo/seed";
import { uid } from "./plan";
import type { LogEntry, Project, User } from "./types";

const KEY = "ensemble:v1";

interface State {
  user: User | null;
  projects: Project[];
}

interface Store extends State {
  login: (user: User) => void;
  logout: () => void;
  updateUser: (patch: Partial<User>) => void;
  addProject: (p: Project) => void;
  deleteProject: (id: string) => void;
  updateProject: (id: string, fn: (p: Project) => Project) => void;
  resetDemo: () => void;
}

const StoreContext = createContext<Store | null>(null);

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const state = JSON.parse(raw) as State;
      return { ...state, projects: state.projects.map(upgradeDemo) };
    }
  } catch {
    // corrupt storage: start fresh
  }
  return { user: null, projects: [demoProject()] };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  const updateProject = useCallback((id: string, fn: (p: Project) => Project) => {
    setState((s) => ({ ...s, projects: s.projects.map((p) => (p.id === id ? fn(p) : p)) }));
  }, []);

  const store: Store = {
    ...state,
    login: (user) => setState((s) => ({ ...s, user })),
    logout: () => setState((s) => ({ ...s, user: null })),
    updateUser: (patch) => setState((s) => (s.user ? { ...s, user: { ...s.user, ...patch } } : s)),
    addProject: (p) => setState((s) => ({ ...s, projects: [p, ...s.projects] })),
    deleteProject: (id) => setState((s) => ({ ...s, projects: s.projects.filter((p) => p.id !== id) })),
    updateProject,
    resetDemo: () => setState((s) => ({ ...s, projects: [demoProject(), ...s.projects.filter((p) => p.id !== "bistro-wien")] })),
  };

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore outside StoreProvider");
  return store;
}

/** `link` marks a message between two participants (agent id or "human"), shown in the orchestrator. */
export function logEntry(who: string, text: string, kind: LogEntry["kind"], link?: { from: string; to: string }): LogEntry {
  return { id: uid(), at: Date.now(), who, text, kind, ...link };
}
