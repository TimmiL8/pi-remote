import { Router } from "express";
import { takeScreenshot } from "../lib/screenshot";

export const screenshotRoutes = Router();

screenshotRoutes.get("/", async (_req, res) => {
  const result = await takeScreenshot();
  if (!result.ok) {
    res.status(502).json({ ok: false, output: `Screenshot failed: ${result.error}` });
    return;
  }
  res.set({ "Content-Type": "image/jpeg", "Cache-Control": "no-store" }).send(result.data);
});
