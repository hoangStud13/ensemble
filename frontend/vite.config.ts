import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Same path as in production, where the backend serves page and WebSocket together.
      "/ws": { target: "ws://localhost:8787", ws: true },
      // Build flow: project state, actions and the built sites
      "/api": { target: "http://localhost:8787" },
      "/sites": { target: "http://localhost:8787" },
    },
  },
});
