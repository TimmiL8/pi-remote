import { Router } from "express";
import { getStatus } from "../lib/status";

export const statusRoutes = Router();

statusRoutes.get("/", async (_req, res) => {
  res.json(await getStatus());
});
