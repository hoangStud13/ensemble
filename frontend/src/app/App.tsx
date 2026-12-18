import { useEffect } from "react";
import { LoginPage } from "../pages/LoginPage";
import { NewProjectPage } from "../pages/NewProjectPage";
import { ProjectsPage } from "../pages/ProjectsPage";
import { WorkspacePage } from "../pages/WorkspacePage";
import { navigate, useRoute } from "../lib/router";
import { StoreProvider, useStore } from "../lib/store";

function Routes() {
  const { user } = useStore();
  const [page, id, tab] = useRoute();
  const target = !user ? "login" : page === "login" || !page ? "projects" : page;

  useEffect(() => {
    if (target !== page) navigate(`/${target}`);
  }, [target, page]);

  if (target === "login") return <LoginPage />;
  if (target === "new") return <NewProjectPage />;
  if (target === "p" && id) return <WorkspacePage projectId={id} tab={tab ?? "board"} />;
  return <ProjectsPage />;
}

export function App() {
  return (
    <StoreProvider>
      <Routes />
    </StoreProvider>
  );
}
