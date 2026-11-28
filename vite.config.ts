import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist/public", emptyOutDir: true },
  server: {
    host: true,
    // In dev, the backend runs separately on port 8080.
    proxy: { "/api": { target: "http://localhost:8080", ws: true } },
  },
});
