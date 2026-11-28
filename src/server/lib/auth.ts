import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { RequestHandler } from "express";
import { config } from "../config";

export const COOKIE_NAME = "pi_remote_session";
export const SESSION_MS = config.auth.sessionDays * 24 * 60 * 60 * 1000;

function sign(value: string): string {
  return crypto.createHmac("sha256", config.auth.sessionSecret).update(value).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function checkPassword(password: string): boolean {
  return safeEqual(password, config.auth.password);
}

/** A session token is "<expiry timestamp>.<signature>", so no server-side storage is needed. */
export function createToken(): string {
  const expires = String(Date.now() + SESSION_MS);
  return `${expires}.${sign(expires)}`;
}

function isValidToken(token: string | undefined): boolean {
  if (!token) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature) return false;
  return safeEqual(signature, sign(expires)) && Number(expires) > Date.now();
}

function getCookie(req: IncomingMessage, name: string): string | undefined {
  const header = req.headers.cookie ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export function isAuthenticated(req: IncomingMessage): boolean {
  return isValidToken(getCookie(req, COOKIE_NAME));
}

export const requireAuth: RequestHandler = (req, res, next) => {
  if (isAuthenticated(req)) {
    next();
  } else {
    res.status(401).json({ ok: false, output: "Not logged in" });
  }
};
