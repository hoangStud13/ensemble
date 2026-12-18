import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Same paths as in production, where the backend serves page, API (with the SSE stream) and built sites.
      "/api": { target: "http://localhost:8787" },
      "/sites": { target: "http://localhost:8787" },
    },
  },
});
