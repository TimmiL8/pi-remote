import { Router } from "express";
import { getMediaState, isMediaAction, runMediaAction, setVolume } from "../lib/media";

export const mediaRoutes = Router();

mediaRoutes.get("/", async (_req, res) => {
  res.json(await getMediaState());
});

mediaRoutes.post("/volume", async (req, res) => {
  const percent = Number(req.body?.percent);
  if (!Number.isFinite(percent)) {
    res.status(400).json({ ok: false, output: "percent must be a number" });
    return;
  }
  res.json(await setVolume(percent));
});

mediaRoutes.post("/:action", async (req, res) => {
  const { action } = req.params;
  if (!isMediaAction(action)) {
    res.status(404).json({ ok: false, output: "Unknown action" });
    return;
  }
  res.json(await runMediaAction(action));
});
