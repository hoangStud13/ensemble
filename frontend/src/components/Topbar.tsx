import { useState, type ReactNode } from "react";
import { errorMessage } from "../lib/api";
import { clearRedirect, navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { MeAvatar, usePersonSeed } from "./AgentAvatar";
import { AvatarDialog } from "./AvatarDialog";

/** App header: logo (links to projects), page-specific content, user menu. */
export function Topbar({ children }: { children?: ReactNode }) {
  const { user, logout, updateUser } = useStore();
  const [profile, setProfile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seed = usePersonSeed(user?.name ?? "");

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
      <a className="topbar__logo" href="#/projects" aria-label="Zu den Projekten">
        <img src="/brand/logo-black.svg" width={118} height={23} alt="ensemble" />
      </a>
      <div className="topbar__middle">{children}</div>
      {user && (
        <div className="topbar__user">
          <button className="topbar__me" onClick={() => setProfile(true)} title={`Mein Profil (${user.email}): Name und Avatar`}>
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
            Abmelden
          </button>
        </div>
      )}
      {user && profile && (
        <AvatarDialog
          title="Mein Profil"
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
