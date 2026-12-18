import type { ReactNode } from "react";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";

/** App header: logo (links to projects), page-specific content, user menu. */
export function Topbar({ children }: { children?: ReactNode }) {
  const { user, logout } = useStore();
  return (
    <header className="topbar">
      <a className="topbar__logo" href="#/projects" aria-label="Zu den Projekten">
        <img src="/brand/logo-black.svg" width={118} height={23} alt="ensemble" />
      </a>
      <div className="topbar__middle">{children}</div>
      {user && (
        <div className="topbar__user">
          <span className="avatar avatar--self" title={user.email}>
            {initials(user.name)}
          </span>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              logout();
              navigate("/login");
            }}
          >
            Abmelden
          </button>
        </div>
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
