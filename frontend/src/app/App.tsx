import { useEffect } from "react";
import { JoinPage } from "../pages/JoinPage";
import { LoginPage } from "../pages/LoginPage";
import { NewProjectPage } from "../pages/NewProjectPage";
import { ProjectsPage } from "../pages/ProjectsPage";
import { WorkspacePage } from "../pages/WorkspacePage";
import { clearRedirect, navigate, peekRedirect, rememberRedirect, useRoute } from "../lib/router";
import { StoreProvider, useStore } from "../lib/store";

/** Pages anyone may open; the join page shows the invitation before asking to log in. */
const PUBLIC = new Set(["login", "join"]);

function Routes() {
  const { user } = useStore();
  const route = useRoute();
  const [page, id, tab] = route;
  const path = `/${route.join("/")}`;

  // Logged out: remember where the user wanted to go, then log in. Logged in: go back there.
  const target = !user ? (page && PUBLIC.has(page) ? page : "login") : !page || page === "login" ? null : page;
  useEffect(() => {
    if (!user) {
      if (target !== page) {
        // Read the address itself: on a deliberate logout it already points to the login page while
        // the route state still shows the old page, and that page must not become the next redirect.
        const leaving = !/^#\/?login(\/|$)/.test(location.hash);
        if (page && leaving) rememberRedirect(path);
        navigate("/login");
      }
      return;
    }
    if (target === null) navigate(peekRedirect() ?? "/projects");
    else clearRedirect();
  }, [user, target, page, path]);

  if (!user) {
    if (page === "join" && id) return <JoinPage token={id} />;
    return <LoginPage mode={page === "login" && id === "register" ? "register" : "login"} />;
  }
  if (target === null) return null;
  if (page === "new") return <NewProjectPage />;
  if (page === "join" && id) return <JoinPage token={id} />;
  if (page === "p" && id) return <WorkspacePage projectId={id} tab={tab ?? "board"} />;
  return <ProjectsPage />;
}

export function App() {
  return (
    <StoreProvider>
      <Routes />
    </StoreProvider>
  );
}
