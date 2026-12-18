import { useState } from "react";
import { AgentAvatar } from "../components/AgentAvatar";
import { T } from "../components/T";
import { Icon } from "../components/Icon";
import { Topbar } from "../components/Topbar";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { useT } from "../lib/i18n";
import type { Project } from "../lib/types";

export function ProjectsPage() {
  const { projects, user, resetDemo, deleteProject } = useStore();
  const t = useT();
  const [deleting, setDeleting] = useState<Project | null>(null);

  return (
    <div className="page">
      <Topbar />
      <main className="container">
        <div className="page-head">
          <div>
            <h1>{t("Projekte")}</h1>
            <p className="muted">{t("Hallo {name}. Wähle ein Projekt oder lege ein neues an.", { name: user?.name ?? "" })}</p>
          </div>
          <div className="row">
            <button className="btn btn--ghost" onClick={resetDemo} title={t("Demo-Projekt Bistro Wien zurücksetzen")}>
              <Icon name="autorenew" /> <T k="Demo zurücksetzen" />
            </button>
            <button className="btn btn--primary" onClick={() => navigate("/new")}>
              + <T k="Neues Projekt" />
            </button>
          </div>
        </div>

        <div className="project-grid">
          {projects.map((p) => {
            const open = p.questions.filter((q) => !q.answer).length;
            const done = p.tickets.filter((x) => x.status === "done").length;
            return (
              <div key={p.id} className="project-card-wrap">
              <button className="card project-card" onClick={() => navigate(`/p/${p.id}/board`)}>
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
                    <AgentAvatar key={a.id} agent={a} size={26} />
                  ))}
                </div>
                <div className="project-card__meta">
                  <span>
                    <T k="{done}/{total} Tickets erledigt" vars={{ done, total: p.tickets.length }} />
                  </span>
                  {open > 0 && (
                    <span className="badge badge--warn">
                      <T k={open > 1 ? "{n} offene Rückfragen" : "{n} offene Rückfrage"} vars={{ n: open }} />
                    </span>
                  )}
                </div>
              </button>
              <button
                className="project-card__delete"
                onClick={() => setDeleting(p)}
                aria-label={t("Projekt „{name}“ löschen", { name: p.name })}
                title={t("Projekt löschen")}
              >
                <TrashGlyph />
              </button>
              </div>
            );
          })}

          <button className="card project-card project-card--new" onClick={() => navigate("/new")}>
            <span className="big-plus">+</span>
            <T k="Neues Projekt anlegen" />
          </button>
        </div>
      </main>

      {deleting && (
        <div className="overlay" onClick={() => setDeleting(null)}>
          <div
            className="overlay__card confirm"
            role="alertdialog"
            aria-labelledby="confirm-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setDeleting(null)}
          >
            <h2 id="confirm-title">{t("Projekt löschen?")}</h2>
            <p className="muted">
              {t("„{name}“ wird mit allen Tickets, Agenten und dem Second Brain entfernt. Das lässt sich nicht rückgängig machen.", {
                name: deleting.name,
              })}
            </p>
            {deleting.id === "bistro-wien" && <p className="muted small">{t("Das Demo-Projekt kannst du später über „Demo zurücksetzen“ wiederherstellen.")}</p>}
            <div className="confirm__actions">
              <button className="btn" onClick={() => setDeleting(null)} autoFocus>
                <T k="Abbrechen" />
              </button>
              <button
                className="btn btn--danger"
                onClick={() => {
                  deleteProject(deleting.id);
                  setDeleting(null);
                }}
              >
                <T k="Löschen" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TrashGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-12M9 7V4.5h6V7" />
    </svg>
  );
}
