import path from "node:path";
import express from "express";
import { warmUp } from "./assistant/agent";
import { config } from "./config";
import { requireAuth } from "./lib/auth";
import { attachTerminal } from "./lib/terminal";
import { assistantRoutes } from "./routes/assistant";
import { authRoutes } from "./routes/auth";
import { fileRoutes } from "./routes/files";
import { jobRoutes } from "./routes/jobs";
import { toolRoutes } from "./routes/tools";
import { mediaRoutes } from "./routes/media";
import { processRoutes } from "./routes/processes";
import { screenshotRoutes } from "./routes/screenshot";
import { shortcutRoutes } from "./routes/shortcuts";
import { statusRoutes } from "./routes/status";

const app = express();
app.use(express.json());

// Login, logout and session check work without being logged in.
app.use("/api", authRoutes);

// Everything below needs a login.
app.use("/api", requireAuth);
app.use("/api/status", statusRoutes);
app.use("/api/shortcuts", shortcutRoutes);
app.use("/api/media", mediaRoutes);
app.use("/api/screenshot", screenshotRoutes);
app.use("/api/processes", processRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/assistant", assistantRoutes);
app.use("/api", toolRoutes);

// In production, the built React app sits next to this file in ./public.
app.use(express.static(path.join(import.meta.dirname, "public")));

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`Pi Remote listening on http://0.0.0.0:${config.port}`);
});

// The console tab connects over a WebSocket at /api/terminal.
attachTerminal(server);

warmUp();
