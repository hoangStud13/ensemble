import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PersonAvatar } from "../components/AgentAvatar";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/icons";
import { Topbar } from "../components/Topbar";
import { BoardView } from "../features/board/BoardView";
import { BrainView } from "../features/brain/BrainView";
import { CustomerView } from "../features/customer/CustomerView";
import { BuildBar } from "../features/build/BuildBar";
import { LogView } from "../features/log/LogView";
import { PreviewView } from "../features/preview/PreviewView";
import { InviteDialog } from "../components/InviteDialog";
import { BuildProvider, toProject, useBuild } from "../lib/build";
import { useStore } from "../lib/store";
import type { Member, Project } from "../lib/types";

/**
 * Props every workspace tab receives. `project` is the read-only projection of the server state;
 * it changes through the `useBuild()` actions. `update` keeps only the browser-local parts
 * (`customer`, `customerContacts`). `me` is the logged-in user's display name.
 */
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
  return (
    <BuildProvider projectId={projectId}>
      <Workspace projectId={projectId} tab={tab} />
    </BuildProvider>
  );
}

function Workspace({ projectId, tab }: { projectId: string; tab: string }) {
  const build = useBuild();
  const { local, updateLocal } = useStore();
  const localPart = local(projectId);
  const project = useMemo(
    () => (build.state ? toProject(build.state, build.brain, localPart) : null),
    [build.state, build.brain, localPart],
  );

  const projectRef = useRef(project);
  projectRef.current = project;
  const update = useCallback(
    (fn: (p: Project) => Project) => {
      updateLocal(projectId, (l) => {
        const base = projectRef.current;
        if (!base) return l;
        // Apply on the freshest local parts, so two updates in a row both count.
        const current: Project = { ...base, customer: l.customer, customerContacts: l.customerContacts };
        const next = fn(current);
        if (
          import.meta.env.DEV &&
          (next.tickets !== current.tickets || next.brain !== current.brain || next.questions !== current.questions || next.agents !== current.agents || next.log !== current.log)
        ) {
          console.warn("update() keeps only customer and customerContacts. Use the useBuild() actions for server data.");
        }
        return { ...l, customer: next.customer, customerContacts: next.customerContacts };
      });
    },
    [projectId, updateLocal],
  );

  const activeTab = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [projectId, tab]);

  if (!project) return <WorkspaceGate />;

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
        <Members members={project.members} />
      </Topbar>
      {build.status === "offline" && (
        <div className="ws-offline" role="status">
          Verbindung zum Server unterbrochen. Es wird automatisch neu verbunden …
        </div>
      )}
      {(active.id === "board" || active.id === "preview") && <BuildBar projectId={project.id} />}
      <main className="workspace">
        <active.View project={project} update={update} me={build.me} />
      </main>
    </div>
  );
}

/** Shown until the project state arrived, or when it cannot be opened. */
function WorkspaceGate() {
  const { access, status } = useBuild();
  const [title, text] =
    access === "forbidden"
      ? ["Kein Zugriff", "Du bist kein Mitglied dieses Projekts. Bitte jemanden aus dem Team um einen Einladungslink."]
      : access === "missing"
        ? ["Projekt nicht gefunden", "Dieses Projekt gibt es nicht (mehr)."]
        : status === "offline"
          ? ["Server nicht erreichbar", "Es wird automatisch neu verbunden …"]
          : ["Projekt wird geladen …", ""];
  return (
    <div className="page">
      <Topbar />
      <main className="container">
        <h1>{title}</h1>
        {text && <p className="muted">{text}</p>}
        <a href="#/projects">Zurück zu den Projekten</a>
      </main>
    </div>
  );
}

/** Avatars of the people in the project and the invite button. */
function Members({ members }: { members: Member[] }) {
  const [open, setOpen] = useState(false);
  const shown = members.slice(0, 5);

  return (
    <div className="ws-members">
      <div className="ws-members__faces" title={members.map((m) => m.name + (m.online ? " (online)" : "")).join(", ")}>
        {shown.map((m) => (
          <span key={m.id} className={`ws-members__face${m.online ? " is-online" : ""}`} style={{ borderColor: m.color }}>
            <PersonAvatar name={m.name} seed={m.avatar} size={26} />
          </span>
        ))}
        {members.length > shown.length && <span className="ws-members__more">+{members.length - shown.length}</span>}
      </div>
      <button className="btn btn--sm" onClick={() => setOpen(true)}>
        <Icon name="join" size={14} /> Einladen
      </button>
      {open && <InviteDialog members={members} onClose={() => setOpen(false)} />}
    </div>
  );
}
