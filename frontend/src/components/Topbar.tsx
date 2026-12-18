import { useState, type ReactNode } from "react";
import { errorMessage } from "../lib/api";
import { clearRedirect, navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { MeAvatar, usePersonSeed } from "./AgentAvatar";
import { AvatarDialog } from "./AvatarDialog";
import { LangToggle } from "./LangToggle";
import { ThemeToggle } from "./ThemeToggle";
import { T } from "./T";
import { useT } from "../lib/i18n";
import { useTheme } from "../lib/theme";

/** App header: logo (links to projects), page-specific content, user menu. */
export function Topbar({ children }: { children?: ReactNode }) {
  const { user, logout, updateUser } = useStore();
  const [profile, setProfile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seed = usePersonSeed(user?.name ?? "");
  const t = useT();
  const ink = useTheme() === "dark" ? "white" : "black";

  async function save(avatar: number, name?: string) {
    setSaving(true);
    setError(null);
    try {
      await updateUser({ avatar, ...(name && name !== user?.name ? { name } : {}) });
      setProfile(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <header className="topbar">
      <a className="topbar__logo" href="#/projects" aria-label={t("Zu den Projekten")}>
        <img src={`/brand/logo-${ink}.svg`} width={118} height={23} alt="ensemble" />
      </a>
      <div className="topbar__middle">{children}</div>
      <div className="topbar__user">
        <ThemeToggle />
        <LangToggle />
        {user && (
          <>
          <button className="topbar__me" onClick={() => setProfile(true)} title={t("Mein Profil ({email}): Name und Avatar", { email: user.email })}>
            <MeAvatar name={user.name} size={32} />
            <span className="topbar__me-name">{user.name}</span>
          </button>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              // A deliberate logout: the next login (maybe someone else's) starts on the project list,
              // not in the project open right now.
              clearRedirect();
              navigate("/login");
              logout();
            }}
          >
            <T k="Abmelden" />
          </button>
          </>
        )}
      </div>
      {user && profile && (
        <AvatarDialog
          title={t("Mein Profil")}
          seed={seed}
          name={user.name}
          error={error}
          busy={saving}
          onSave={(avatar, name) => void save(avatar, name)}
          onClose={() => {
            setProfile(false);
            setError(null);
          }}
        />
      )}
    </header>
  );
}
