import { useEffect, useState } from "react";
import type { BuildPhase } from "../../../shared/build";
import { Icon } from "../components/Icon";
import { Topbar } from "../components/Topbar";
import { demoLocal, demoProjectInput } from "../demo/seed";
import { api, errorMessage } from "../lib/api";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";

const PHASE_LABEL: Record<BuildPhase, string> = {
  planning: "PM plant",
  setup: "Vorbereitung",
  building: "Agenten bauen",
  review: "Abnahme",
  approved: "Freigegeben",
};

const PHASE_BADGE: Record<BuildPhase, string> = {
  planning: "badge--warn",
  setup: "",
  building: "badge--warn",
  review: "badge--warn",
  approved: "badge--ok",
};

export function ProjectsPage() {
  const { projects, projectsStatus, projectsError, refreshProjects, updateLocal, user } = useStore();
  const [creating, setCreating] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  // Load the list every time the page opens: projects joined or changed elsewhere show up without a reload.
  const userId = user?.id;
  useEffect(() => {
    if (userId) void refreshProjects();
  }, [userId, refreshProjects]);

  async function createDemo() {
    setCreating(true);
    setDemoError(null);
    try {
      const state = await api.createProject(demoProjectInput());
      updateLocal(state.projectId, () => demoLocal());
      void refreshProjects();
      navigate(`/p/${state.projectId}/board`);
    } catch (err) {
      setDemoError(errorMessage(err));
      setCreating(false);
    }
  }

  return (
    <div className="page">
      <Topbar />
      <main className="container">
        <div className="page-head">
          <div>
            <h1>Projekte</h1>
            <p className="muted">Hallo {user?.name}. Wähle ein Projekt oder lege ein neues an.</p>
          </div>
          <div className="row">
            <button className="btn btn--ghost" onClick={createDemo} disabled={creating} title="Legt das Beispielprojekt mit Projektwissen auf dem Server an">
              <Icon name="autorenew" /> {creating ? "Lege an …" : "Demo-Projekt Bistro Wien anlegen"}
            </button>
            <button className="btn btn--primary" onClick={() => navigate("/new")}>
              + Neues Projekt
            </button>
          </div>
        </div>

        {(demoError || projectsStatus === "error") && (
          <p className="form-error" role="alert">
            {demoError ?? projectsError}{" "}
            {projectsStatus === "error" && (
              <button className="btn btn--sm" onClick={() => void refreshProjects()}>
                Erneut versuchen
              </button>
            )}
          </p>
        )}

        {projectsStatus === "loading" && projects.length === 0 && <p className="muted">Projekte werden geladen …</p>}

        {projectsStatus === "ready" && projects.length === 0 && (
          <div className="card projects-empty">
            <Icon name="business_center" size={28} />
            <h2>Noch keine Projekte</h2>
            <p className="muted">
              Lege ein neues Projekt an oder starte mit dem Demo-Projekt Bistro Wien. Wurdest du eingeladen? Öffne einfach den
              Einladungslink.
            </p>
            <div className="row">
              <button className="btn" onClick={createDemo} disabled={creating}>
                Demo-Projekt anlegen
              </button>
              <button className="btn btn--primary" onClick={() => navigate("/new")}>
                + Neues Projekt
              </button>
            </div>
          </div>
        )}

        {projects.length > 0 && (
          <div className="project-grid">
            {projects.map((p) => {
              const progress = p.tickets ? Math.round((p.ticketsDone / p.tickets) * 100) : 0;
              return (
                <button key={p.id} className="card project-card" onClick={() => navigate(`/p/${p.id}/board`)}>
                  <div className="project-card__head">
                    <span className="project-card__icon">
                      <Icon name="business_center" size={20} />
                    </span>
                    <div className="project-card__title">
                      <h3>{p.name}</h3>
                      <span className="muted small">{p.client}</span>
                    </div>
                    <span className={`badge ${PHASE_BADGE[p.phase]}`}>{PHASE_LABEL[p.phase]}</span>
                  </div>
                  <p className="project-card__desc">{p.description}</p>
                  <div className="project-card__progress" aria-label={`${p.ticketsDone} von ${p.tickets} Tickets erledigt`}>
                    <span style={{ width: `${progress}%` }} />
                  </div>
                  <div className="project-card__meta">
                    <span>
                      {p.tickets ? `${p.ticketsDone}/${p.tickets} Tickets erledigt` : p.phase === "planning" ? "Tickets werden geplant" : "Noch keine Tickets"}
                    </span>
                    <span className="row">
                      {p.agentsWorking > 0 && (
                        <span className="badge badge--ok">
                          {p.agentsWorking} {p.agentsWorking === 1 ? "Agent arbeitet" : "Agenten arbeiten"}
                        </span>
                      )}
                      <span className="badge" title="Mitglieder">
                        {p.members} {p.members === 1 ? "Person" : "Personen"}
                      </span>
                    </span>
                  </div>
                </button>
              );
            })}

            <button className="card project-card project-card--new" onClick={() => navigate("/new")}>
              <span className="big-plus">+</span>
              Neues Projekt anlegen
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
