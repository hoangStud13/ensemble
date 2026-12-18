import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { createApp } from "./app";
import { createAuthApi } from "./auth/api";
import { InviteService } from "./auth/invites";
import { AuthService } from "./auth/service";
import { createAiClient } from "./build/ai";
import { createBuildApi } from "./build/api";
import { BuildRunner } from "./build/runner";
import { ProjectStore } from "./build/store";
import { config } from "./config/env";
import { createStaticHandler } from "./http/static";
import { handleVoiceSession } from "./http/voice";
import { createStorage } from "./storage";

// In production one process serves the built frontend, the API and the event streams on the same port.
// In development Vite serves the frontend and proxies /api and /sites here.
const serveStatic = existsSync(config.staticDir) ? createStaticHandler(config.staticDir) : null;

// Build flow: project state under one prefix per project, agents, built sites.
const storage = createStorage();
const ai = createAiClient();
const projects = new ProjectStore(storage);
// The runner loads the role definitions (agents/*.md) and fails loudly at startup if one is missing.
const runner = new BuildRunner(projects, ai);
const auth = new AuthService(storage);
const authApi = createAuthApi({ auth, invites: new InviteService(storage), store: projects, runner });
const buildApi = createBuildApi(projects, runner, auth);

const server = createServer(createApp({ authApi, buildApi, voiceApi: (req, res) => void handleVoiceSession(req, res), serveStatic }));

server.listen(config.port, () => {
  console.log(`Server on http://localhost:${config.port}`);
  console.log(`Project data: ${storage.label}`);
  console.log(ai ? `Agents use ${ai.label}` : "No AI key set: agents play the built-in demo run");
  console.log(serveStatic ? `Serving frontend from ${config.staticDir}` : "No frontend build found: API only");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Open event streams would keep server.close() waiting.
    server.closeAllConnections();
    void projects.flush().finally(() => server.close(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
