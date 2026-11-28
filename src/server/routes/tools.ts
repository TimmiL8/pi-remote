import { Router } from "express";
import { getCover, getGames, launchGame, quitGame } from "../lib/games";
import { getHardware } from "../lib/hardware";
import { scanNetwork, setDeviceLabel } from "../lib/network";

// Games, hardware monitor and Wi-Fi devices.
export const toolRoutes = Router();

toolRoutes.get("/games", async (_req, res) => {
  res.json(await getGames());
});

toolRoutes.post("/games/quit", async (_req, res) => {
  res.json(await quitGame());
});

toolRoutes.post("/games/:id/launch", async (req, res) => {
  res.json(await launchGame(req.params.id));
});

toolRoutes.get("/games/cover/:appId", async (req, res) => {
  const image = await getCover(req.params.appId);
  if (!image) {
    res.status(404).end();
    return;
  }
  res.set({ "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=604800" }).send(image);
});

toolRoutes.get("/hardware", async (_req, res) => {
  const snapshot = await getHardware();
  if (!snapshot) {
    res.status(502).json({ ok: false, output: "Couldn't read the PC's sensors" });
    return;
  }
  res.json(snapshot);
});

toolRoutes.get("/network", async (_req, res) => {
  res.json(await scanNetwork());
});

toolRoutes.put("/network/:mac/label", async (req, res) => {
  await setDeviceLabel(req.params.mac, String(req.body?.label ?? ""));
  res.json({ ok: true, output: "Saved" });
});
