import { Icon } from "../components/Icon";
import { Topbar } from "../components/Topbar";
import { ROLES } from "../lib/roles";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";

export function ProjectsPage() {
  const { projects, user, resetDemo } = useStore();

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
            <button className="btn btn--ghost" onClick={resetDemo} title="Demo-Projekt Bistro Wien zurücksetzen">
              <Icon name="autorenew" /> Demo zurücksetzen
            </button>
            <button className="btn btn--primary" onClick={() => navigate("/new")}>
              + Neues Projekt
            </button>
          </div>
        </div>

        <div className="project-grid">
          {projects.map((p) => {
            const open = p.questions.filter((q) => !q.answer).length;
            const done = p.tickets.filter((t) => t.status === "done").length;
            return (
              <button key={p.id} className="card project-card" onClick={() => navigate(`/p/${p.id}/board`)}>
                <div className="project-card__head">
                  <span className="project-card__icon">
                    <Icon name="business_center" size={20} />
                  </span>
                  <div>
                    <h3>{p.name}</h3>
                    <span className="muted small">{p.client}</span>
                  </div>
                </div>
                <p className="project-card__desc">{p.description}</p>
                <div className="project-card__agents">
                  {p.agents.map((a) => (
                    <span key={a.id} className="role-dot" style={{ background: ROLES[a.role].color }} title={a.name}>
                      <Icon name={ROLES[a.role].icon} size={12} />
                    </span>
                  ))}
                </div>
                <div className="project-card__meta">
                  <span>
                    {done}/{p.tickets.length} Tickets erledigt
                  </span>
                  {open > 0 && <span className="badge badge--warn">{open} offene Rückfrage{open > 1 ? "n" : ""}</span>}
                </div>
              </button>
            );
          })}

          <button className="card project-card project-card--new" onClick={() => navigate("/new")}>
            <span className="big-plus">+</span>
            Neues Projekt anlegen
          </button>
        </div>
      </main>
    </div>
  );
}
