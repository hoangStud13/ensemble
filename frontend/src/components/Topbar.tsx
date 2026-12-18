import { useState, type ReactNode } from "react";
import { navigate } from "../lib/router";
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
  const seed = usePersonSeed(user?.name ?? "");
  const t = useT();
  const ink = useTheme() === "dark" ? "white" : "black";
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
          <button className="topbar__me" onClick={() => setProfile(true)} title={t("Mein Profil: Avatar wählen")}>
            <MeAvatar name={user.name} size={32} />
            <span className="topbar__me-name">{user.name}</span>
          </button>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              logout();
              navigate("/login");
            }}
          >
            <T k="Abmelden" />
          </button>
          </>
        )}
      </div>
      {user && profile && (
        <AvatarDialog
          title={t("Dein Avatar")}
          seed={seed}
          onSave={(avatar) => {
            updateUser({ avatar });
            setProfile(false);
          }}
          onClose={() => setProfile(false)}
        />
      )}
    </header>
  );
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}
