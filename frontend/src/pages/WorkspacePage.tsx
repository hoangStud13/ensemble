import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/icons";
import { Topbar } from "../components/Topbar";
import { BoardView } from "../features/board/BoardView";
import { BrainView } from "../features/brain/BrainView";
import { CustomerView } from "../features/customer/CustomerView";
import { BuildBar } from "../features/build/BuildBar";
import { LogView } from "../features/log/LogView";
import { PreviewView } from "../features/preview/PreviewView";
import { BuildProvider, fetchSharedProject } from "../lib/build";
import { useStore } from "../lib/store";
import type { Project } from "../lib/types";

/** Props every workspace tab receives. `me` is the logged-in user's display name. */
export interface TabProps {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
  me: string;
}

const TABS: { id: string; label: string; icon: IconName; View: (props: TabProps) => React.ReactNode }[] = [
  { id: "board", label: "Board", icon: "auto_awesome_mosaic", View: BoardView },
  { id: "preview", label: "Vorschau", icon: "devices_fold", View: PreviewView },
  { id: "brain", label: "Second Brain", icon: "cognition", View: BrainView },
  { id: "customer", label: "Kunde", icon: "attach_email", View: CustomerView },
  { id: "log", label: "Protokoll", icon: "browse_activity", View: LogView },
];

export function WorkspacePage({ projectId, tab }: { projectId: string; tab: string }) {
  const { projects, updateProject, addProject, user } = useStore();
  const project = projects.find((p) => p.id === projectId);
  const activeTab = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [projectId, tab]);

  const update = useCallback((fn: (p: Project) => Project) => updateProject(projectId, fn), [updateProject, projectId]);
  const me = user?.name ?? "Gast";

  // Opened through a shared link on another laptop: the project lives on the server, fetch it once.
  const [lookup, setLookup] = useState<"loading" | "missing">("loading");
  const known = Boolean(project);
  const addRef = useRef(addProject);
  addRef.current = addProject;
  useEffect(() => {
    if (known) return;
    let stale = false;
    setLookup("loading");
    fetchSharedProject(projectId)
      .then((shared) => {
        if (stale) return;
        if (shared) addRef.current(shared);
        else setLookup("missing");
      })
      .catch(() => !stale && setLookup("missing"));
    return () => {
      stale = true;
    };
  }, [known, projectId]);

  if (!project) {
    return (
      <div className="page">
        <Topbar />
        <main className="container">
          <h1>{lookup === "loading" ? "Projekt wird geladen …" : "Projekt nicht gefunden"}</h1>
          <a href="#/projects">Zurück zu den Projekten</a>
        </main>
      </div>
    );
  }

  const active = TABS.find((t) => t.id === tab) ?? TABS[0]!;
  const openQuestions = project.questions.filter((q) => !q.answer).length;
  const pendingDrafts = project.customer.filter((m) => m.draft && !m.sentAt && !m.review).length;

  return (
    <div className="page">
      <Topbar>
        <span className="topbar__project">{project.name}</span>
        <nav className="tabs">
          {TABS.map((t) => (
            <a
              key={t.id}
              ref={t.id === active.id ? activeTab : undefined}
              aria-current={t.id === active.id ? "page" : undefined}
              href={`#/p/${project.id}/${t.id}`}
              className={`tab ${t.id === active.id ? "tab--active" : ""}`}
            >
              <Icon name={t.icon} size={16} />
              {t.label}
              {t.id === "board" && openQuestions > 0 && <span className="tab__count">{openQuestions}</span>}
              {t.id === "customer" && pendingDrafts > 0 && <span className="tab__count">{pendingDrafts}</span>}
            </a>
          ))}
        </nav>
      </Topbar>
      <BuildProvider project={project} update={update} me={me}>
        {(active.id === "board" || active.id === "preview") && <BuildBar projectId={project.id} />}
        <main className="workspace">
          <active.View project={project} update={update} me={me} />
        </main>
      </BuildProvider>
    </div>
  );
}
