// Target of an invite link (#/join/<token>): shows the project and lets the user join it.
// Works logged out as well, so the person sees what they were invited to before signing in.
import { useEffect, useState } from "react";
import type { InviteInfo } from "../../../shared/api";
import { Icon } from "../components/Icon";
import { LangToggle } from "../components/LangToggle";
import { T } from "../components/T";
import { ThemeToggle } from "../components/ThemeToggle";
import { api, ApiError, errorMessage } from "../lib/api";
import { translate, useT } from "../lib/i18n";
import { navigate, rememberRedirect } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme } from "../lib/theme";

export function JoinPage({ token }: { token: string }) {
  const { user, refreshProjects } = useStore();
  const t = useT();
  const ink = useTheme() === "dark" ? "white" : "black";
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
            ? translate("Dieser Einladungslink ist ungültig oder abgelaufen.")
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
        <p className="login__claim">{t("Gemeinsam mit Menschen und Agenten an einem Projekt arbeiten.")}</p>
        <ul className="login__points">
          <li>{t("Tickets, Agentenschritte und Rückfragen live sehen")}</li>
          <li>{t("Rückfragen beantworten, Ergebnisse freigeben")}</li>
          <li>{t("Das Second Brain des Projekts nutzen")}</li>
        </ul>
      </aside>

      <main className="login__main">
        <div className="login__lang">
          <ThemeToggle />
          <LangToggle />
        </div>
        <div className="login__form">
          <img src={`/brand/symbol-${ink}.svg`} width={40} alt="" />
          <h1>{t("Einladung")}</h1>

          {!info && !loadError && <p className="muted">{t("Einladung wird geladen …")}</p>}

          {loadError && (
            <>
              <p className="form-error" role="alert">
                {loadError}
              </p>
              <a className="btn btn--block" href={user ? "#/projects" : "#/login"}>
                <T k={user ? "Zu meinen Projekten" : "Zur Anmeldung"} />
              </a>
            </>
          )}

          {info && (
            <>
              <p className="muted">
                {t("{name} lädt dich zur Mitarbeit an diesem Projekt ein.", { name: info.invitedBy })}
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
                  <T k={info.members === 1 ? "{n} Mitglied" : "{n} Mitglieder"} vars={{ n: info.members }} />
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
                    <T k={joining ? "Trete bei …" : "Beitreten"} />
                  </button>
                  <p className="muted small">
                    {t("Angemeldet als {name}.", { name: user.name })} <a href="#/projects">{t("Abbrechen")}</a>
                  </p>
                </>
              ) : (
                <>
                  <button className="btn btn--primary btn--block" onClick={() => signIn(false)}>
                    <T k="Anmelden und beitreten" />
                  </button>
                  <button className="btn btn--block" onClick={() => signIn(true)}>
                    <T k="Konto anlegen und beitreten" />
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
