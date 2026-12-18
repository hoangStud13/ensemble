import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { createAiClient } from "./build/ai";
import { createBuildApi } from "./build/api";
import { BuildRunner } from "./build/runner";
import { ProjectStore } from "./build/store";
import { config } from "./config/env";
import { createStaticHandler } from "./http/static";
import { attachRealtime } from "./realtime/server";
import { FsStorage } from "./storage/storage";

// In production one process serves the built frontend and the WebSocket on the same port.
// In development Vite serves the frontend and proxies /ws here.
const serveStatic = existsSync(config.staticDir) ? createStaticHandler(config.staticDir) : null;

// Build flow: project state under one prefix per project, agents, built sites.
const storage = new FsStorage(config.dataDir);
const ai = createAiClient();
const projects = new ProjectStore(storage, () => (ai ? "live" : "scripted"));
const buildApi = createBuildApi(projects, new BuildRunner(projects, ai));

const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
    return;
  }
  if (buildApi(req, res)) return;
  if (serveStatic) {
    serveStatic(req, res);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain" }).end("No frontend build here: use the Vite dev server.");
});

const wss = attachRealtime(server);

server.listen(config.port, () => {
  console.log(`Server on http://localhost:${config.port} (WebSocket: /ws, max ${config.maxUsersPerRoom} per room)`);
  console.log(`Project data: ${storage.label}`);
  console.log(ai ? `Agents use ${ai.label}` : "No AI key set: agents play the built-in demo run");
  console.log(serveStatic ? `Serving frontend from ${config.staticDir}` : "No frontend build found: API only");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    wss.close();
    void projects.flush().finally(() => server.close(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
