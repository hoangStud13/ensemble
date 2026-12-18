// Target of an invite link (#/join/<token>): shows the project and lets the user join it.
// Works logged out as well, so the person sees what they were invited to before signing in.
import { useEffect, useState } from "react";
import type { InviteInfo } from "../../../shared/api";
import { Icon } from "../components/Icon";
import { api, ApiError, errorMessage } from "../lib/api";
import { navigate, rememberRedirect } from "../lib/router";
import { useStore } from "../lib/store";

export function JoinPage({ token }: { token: string }) {
  const { user, refreshProjects } = useStore();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setInfo(null);
    setLoadError(null);
    api
      .inviteInfo(token)
      .then((i) => !stale && setInfo(i))
      .catch((err: unknown) => {
        if (stale) return;
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? "Dieser Einladungslink ist ungültig oder abgelaufen."
            : errorMessage(err),
        );
      });
    return () => {
      stale = true;
    };
  }, [token]);

  async function join() {
    setJoining(true);
    setJoinError(null);
    try {
      const { projectId } = await api.acceptInvite(token);
      void refreshProjects();
      navigate(`/p/${projectId}/board`);
    } catch (err) {
      setJoinError(errorMessage(err));
      setJoining(false);
    }
  }

  function signIn(register: boolean) {
    rememberRedirect(`/join/${token}`);
    navigate(register ? "/login/register" : "/login");
  }

  return (
    <div className="login">
      <aside className="login__brand">
        <img src="/brand/stacked-white.svg" width={180} alt="ensemble" />
        <p className="login__claim">Gemeinsam mit Menschen und Agenten an einem Projekt arbeiten.</p>
        <ul className="login__points">
          <li>Tickets, Agentenschritte und Rückfragen live sehen</li>
          <li>Rückfragen beantworten, Ergebnisse freigeben</li>
          <li>Das Second Brain des Projekts nutzen</li>
        </ul>
      </aside>

      <main className="login__main">
        <div className="login__form">
          <img src="/brand/symbol-black.svg" width={40} alt="" />
          <h1>Einladung</h1>

          {!info && !loadError && <p className="muted">Einladung wird geladen …</p>}

          {loadError && (
            <>
              <p className="form-error" role="alert">
                {loadError}
              </p>
              <a className="btn btn--block" href={user ? "#/projects" : "#/login"}>
                {user ? "Zu meinen Projekten" : "Zur Anmeldung"}
              </a>
            </>
          )}

          {info && (
            <>
              <p className="muted">
                <strong>{info.invitedBy}</strong> lädt dich zur Mitarbeit an diesem Projekt ein.
              </p>
              <div className="card join-card">
                <span className="project-card__icon">
                  <Icon name="business_center" size={20} />
                </span>
                <div>
                  <h3>{info.name}</h3>
                  {info.client && <span className="muted small">{info.client}</span>}
                </div>
                <span className="badge join-card__members">
                  {info.members} {info.members === 1 ? "Mitglied" : "Mitglieder"}
                </span>
              </div>

              {joinError && (
                <p className="form-error" role="alert">
                  {joinError}
                </p>
              )}

              {user ? (
                <>
                  <button className="btn btn--primary btn--block" onClick={join} disabled={joining}>
                    {joining ? "Trete bei …" : "Beitreten"}
                  </button>
                  <p className="muted small">
                    Angemeldet als {user.name}. <a href="#/projects">Abbrechen</a>
                  </p>
                </>
              ) : (
                <>
                  <button className="btn btn--primary btn--block" onClick={() => signIn(false)}>
                    Anmelden und beitreten
                  </button>
                  <button className="btn btn--block" onClick={() => signIn(true)}>
                    Konto anlegen und beitreten
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
