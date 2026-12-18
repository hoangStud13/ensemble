import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { config } from "./config/env";
import { createStaticHandler } from "./http/static";
import { attachRealtime } from "./realtime/server";
import { handleVoiceSession } from "./http/voice";

// In production one process serves the built frontend and the WebSocket on the same port.
// In development Vite serves the frontend and proxies /ws here.
const serveStatic = existsSync(config.staticDir) ? createStaticHandler(config.staticDir) : null;

const server = createServer((req, res) => {
  if (req.url === "/api/voice/session") {
    void handleVoiceSession(req, res);
    return;
  }
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
    return;
  }
  if (serveStatic) {
    serveStatic(req, res);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain" }).end("No frontend build here: use the Vite dev server.");
});

const wss = attachRealtime(server);

server.listen(config.port, () => {
  console.log(`Server on http://localhost:${config.port} (WebSocket: /ws, max ${config.maxUsersPerRoom} per room)`);
  console.log(serveStatic ? `Serving frontend from ${config.staticDir}` : "No frontend build found: API only");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
