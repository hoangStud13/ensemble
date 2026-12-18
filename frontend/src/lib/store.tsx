// App state: the session (token + user) and the list of the user's projects, both from the server.
// Only the parts of a project the server does not own (customer messages and customer contacts)
// stay in this browser, per project id.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LoginInput, ProfilePatch, ProjectSummary, RegisterInput, Session } from "../../../shared/api";
import { api, errorMessage, setApiToken, setUnauthorizedHandler } from "./api";
import type { Project, User } from "./types";

const SESSION_KEY = "ensemble:session";
const LOCAL_KEY = "ensemble:local";
/** Projects of the old local-only version; removed so nothing stale shows up. */
const LEGACY_KEY = "ensemble:v1";

/** The parts of a project only this browser keeps. */
export type LocalProject = Pick<Project, "customer" | "customerContacts" | "demo">;

const EMPTY_LOCAL: LocalProject = { customer: [] };

export type ProjectsStatus = "idle" | "loading" | "ready" | "error";

interface Store {
  user: User | null;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => void;
  updateUser: (patch: ProfilePatch) => Promise<void>;
  projects: ProjectSummary[];
  projectsStatus: ProjectsStatus;
  projectsError: string | null;
  refreshProjects: () => Promise<void>;
  /** Local-only parts of a project (empty defaults when nothing is stored). */
  local: (projectId: string) => LocalProject;
  updateLocal: (projectId: string, fn: (l: LocalProject) => LocalProject) => void;
}

const StoreContext = createContext<Store | null>(null);

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function loadSession(): Session | null {
  localStorage.removeItem(LEGACY_KEY);
  const session = readJson<Session>(SESSION_KEY);
  const valid = session && typeof session.token === "string" && session.user ? session : null;
  // Set before the first render so the first requests already carry the token.
  setApiToken(valid?.token ?? null);
  return valid;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsStatus, setProjectsStatus] = useState<ProjectsStatus>("idle");
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [locals, setLocals] = useState<Record<string, LocalProject>>(() => readJson(LOCAL_KEY) ?? {});

  const apply = useCallback((next: Session | null) => {
    setApiToken(next?.token ?? null);
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
    setSession(next);
    if (!next) {
      setProjects([]);
      setProjectsStatus("idle");
      setProjectsError(null);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(locals));
  }, [locals]);

  // A token the server no longer accepts ends the session on this laptop.
  useEffect(() => {
    setUnauthorizedHandler(() => apply(null));
    return () => setUnauthorizedHandler(null);
  }, [apply]);

  // Restore: check the stored token once and take the current profile from the server.
  const token = session?.token ?? null;
  const restored = useRef(false);
  useEffect(() => {
    if (!token || restored.current) return;
    restored.current = true;
    api
      .me()
      .then((user) => setSession((s) => (s && s.token === token ? persist({ ...s, user }) : s)))
      .catch(() => undefined); // 401 is handled above; offline keeps the cached user
  }, [token]);

  const refreshProjects = useCallback(async () => {
    setProjectsStatus((s) => (s === "ready" ? s : "loading"));
    try {
      const list = await api.projects();
      setProjects([...list].sort((a, b) => b.createdAt - a.createdAt));
      setProjectsStatus("ready");
      setProjectsError(null);
    } catch (err) {
      setProjectsStatus("error");
      setProjectsError(errorMessage(err));
    }
  }, []);

  const login = useCallback(async (input: LoginInput) => apply(await api.login(input)), [apply]);
  const register = useCallback(async (input: RegisterInput) => apply(await api.register(input)), [apply]);
  const logout = useCallback(() => {
    void api.logout().catch(() => undefined);
    apply(null);
  }, [apply]);
  const updateUser = useCallback(async (patch: ProfilePatch) => {
    const user = await api.updateMe(patch);
    setSession((s) => (s ? persist({ ...s, user }) : s));
  }, []);

  const local = useCallback((projectId: string) => locals[projectId] ?? EMPTY_LOCAL, [locals]);
  const updateLocal = useCallback((projectId: string, fn: (l: LocalProject) => LocalProject) => {
    setLocals((all) => ({ ...all, [projectId]: fn(all[projectId] ?? EMPTY_LOCAL) }));
  }, []);

  const store = useMemo<Store>(
    () => ({
      user: session?.user ?? null,
      login,
      register,
      logout,
      updateUser,
      projects,
      projectsStatus,
      projectsError,
      refreshProjects,
      local,
      updateLocal,
    }),
    [session, login, register, logout, updateUser, projects, projectsStatus, projectsError, refreshProjects, local, updateLocal],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

function persist(session: Session): Session {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore outside StoreProvider");
  return store;
}
