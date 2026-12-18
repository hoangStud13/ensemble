import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  cacheDir: `node_modules/.vite-${mode}`,
  server: {
    ...(mode === "https" && {
      port: 5174,
      strictPort: true,
      https: {
        key: readFileSync("../.certs/localhost.key"),
        cert: readFileSync("../.certs/localhost.crt"),
      },
    }),
    // The local certificate and credentials are outside the frontend root.
    fs: { deny: ["**/.env", "**/.env.*", "**/*.{crt,pem,key,pfx}", "**/.git/**", "**/.certs/**", "**/.venv/**"] },
    proxy: {
      "/api/voice": {
        target: "http://127.0.0.1:8787",
        configure(proxy) {
          proxy.on("proxyReq", (out, req) => {
            out.setHeader("x-ensemble-client", req.socket.remoteAddress ?? "");
          });
        },
      },
      // Same path as in production, where the backend serves page and WebSocket together.
      "/ws": { target: "ws://localhost:8787", ws: true },
    },
  },
}));
