import { Router } from "express";
import { checkPassword, COOKIE_NAME, createToken, isAuthenticated, SESSION_MS } from "../lib/auth";

export const authRoutes = Router();

authRoutes.get("/session", (req, res) => {
  res.json({ loggedIn: isAuthenticated(req) });
});

authRoutes.post("/login", async (req, res) => {
  if (!checkPassword(String(req.body?.password ?? ""))) {
    // Slow down password guessing.
    await new Promise((r) => setTimeout(r, 1000));
    res.status(401).json({ ok: false, output: "Wrong password" });
    return;
  }
  res.cookie(COOKIE_NAME, createToken(), { httpOnly: true, sameSite: "strict", maxAge: SESSION_MS });
  res.json({ ok: true, output: "Logged in" });
});

authRoutes.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true, output: "Logged out" });
});
