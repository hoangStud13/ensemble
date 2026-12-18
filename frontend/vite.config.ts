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
      // The voice session checks that the caller is local: pass the client address on.
      "/api/voice": {
        target: "http://127.0.0.1:8787",
        configure(proxy) {
          proxy.on("proxyReq", (out, req) => {
            out.setHeader("x-ensemble-client", req.socket.remoteAddress ?? "");
          });
        },
      },
      // Same paths as in production, where the backend serves page, API (with the SSE stream) and built sites.
      "/api": { target: "http://localhost:8787" },
      "/sites": { target: "http://localhost:8787" },
    },
  },
}));
