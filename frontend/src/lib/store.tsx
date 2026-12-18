// Local app state, persisted in localStorage. The backend will later sync this in real time (F03).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { demoProject } from "../demo/seed";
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
  addProject: (p: Project) => void;
  updateProject: (id: string, fn: (p: Project) => Project) => void;
  resetDemo: () => void;
}

const StoreContext = createContext<Store | null>(null);

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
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
    addProject: (p) => setState((s) => ({ ...s, projects: [p, ...s.projects] })),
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

export function logEntry(who: string, text: string, kind: LogEntry["kind"]): LogEntry {
  return { id: uid(), at: Date.now(), who, text, kind };
}
