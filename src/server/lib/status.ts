import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import { config } from "../config";
import type { StatusInfo } from "../../shared/types";

/** The PC counts as online if its SSH port accepts a connection. */
export function isPcOnline(): Promise<boolean> {
  return new Promise((resolve) => {
    // 2.5 s: the Pi's Wi-Fi can be slow to answer, e.g. during a network scan.
    const socket = net.connect({ host: config.pc.host, port: 22, timeout: 2500 });
    const done = (online: boolean) => {
      socket.destroy();
      resolve(online);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function readPiTemperature(): Promise<number | null> {
  try {
    const raw = await fs.readFile("/sys/class/thermal/thermal_zone0/temp", "utf8");
    return Math.round(Number(raw) / 100) / 10;
  } catch {
    return null; // Not on a Pi (e.g. running in dev on the PC).
  }
}

export async function getStatus(): Promise<StatusInfo> {
  const [online, tempC] = await Promise.all([isPcOnline(), readPiTemperature()]);
  return {
    pc: { online },
    pi: {
      tempC,
      load: os.loadavg()[0],
      memUsedPercent: Math.round((1 - os.freemem() / os.totalmem()) * 100),
      uptimeSeconds: Math.round(os.uptime()),
    },
  };
}
