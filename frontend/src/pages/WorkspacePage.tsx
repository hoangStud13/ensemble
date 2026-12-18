import { useEffect, useRef } from "react";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/icons";
import { Topbar } from "../components/Topbar";
import { BoardView } from "../features/board/BoardView";
import { BrainView } from "../features/brain/BrainView";
import { CustomerView } from "../features/customer/CustomerView";
import { LogView } from "../features/log/LogView";
import { PreviewView } from "../features/preview/PreviewView";
import { useStore } from "../lib/store";
import { useT } from "../lib/i18n";
import { TeamProvider } from "../lib/team";
import { T } from "../components/T";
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
  const { projects, updateProject, user } = useStore();
  const project = projects.find((p) => p.id === projectId);
  const t = useT();
  const activeTab = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [projectId, tab]);

  if (!project) {
    return (
      <div className="page">
        <Topbar />
        <main className="container">
          <h1>{t("Projekt nicht gefunden")}</h1>
          <a href="#/projects">{t("Zurück zu den Projekten")}</a>
        </main>
      </div>
    );
  }

  const active = TABS.find((x) => x.id === tab) ?? TABS[0]!;
  const openQuestions = project.questions.filter((q) => !q.answer).length;
  const pendingDrafts = project.customer.filter((m) => m.draft && !m.sentAt && !m.review).length;

  return (
    <div className="page">
      <Topbar>
        <span className="topbar__project">{project.name}</span>
        <nav className="tabs">
          {TABS.map((x) => (
            <a
              key={x.id}
              ref={x.id === active.id ? activeTab : undefined}
              aria-current={x.id === active.id ? "page" : undefined}
              href={`#/p/${project.id}/${x.id}`}
              className={`tab ${x.id === active.id ? "tab--active" : ""}`}
            >
              <Icon name={x.icon} size={16} />
              <T k={x.label} />
              {x.id === "board" && openQuestions > 0 && (
                <span className="tab__count" title={t("{n} offene Rückfragen", { n: openQuestions })}>{openQuestions}</span>
              )}
              {x.id === "customer" && pendingDrafts > 0 && (
                <span className="tab__count" title={t("{n} Entwürfe warten auf Freigabe", { n: pendingDrafts })}>{pendingDrafts}</span>
              )}
            </a>
          ))}
        </nav>
      </Topbar>
      <main className="workspace">
        <TeamProvider project={project} me={user?.name ?? t("Gast")}>
          <active.View project={project} update={(fn) => updateProject(project.id, fn)} me={user?.name ?? t("Gast")} />
        </TeamProvider>
      </main>
    </div>
  );
}
