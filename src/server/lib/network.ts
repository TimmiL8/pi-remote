import { execFile } from "node:child_process";
import { Resolver } from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "../config";
import type { NetworkDevice } from "../../shared/types";

// Runs on the Pi itself (it's on the same network). Combines three sources:
//   1. a quick ping of every address, to see who's online right now
//   2. Pi-hole's device list: MAC addresses, manufacturers, when first seen
//   3. the router's DNS, which usually knows device names from DHCP

const run = promisify(execFile);

const SUBNET = config.pc.host.split(".").slice(0, 3).join(".");
const ROUTER = `${SUBNET}.1`;
const LABELS_FILE = path.join(os.homedir(), ".config", "pi-remote", "device-labels.json");

interface PiholeRow {
  mac: string;
  vendor: string | null;
  firstSeen: number | null;
  ip: string | null;
  name: string | null;
  lastSeen: number | null;
}

async function pingSweep(): Promise<Set<string>> {
  const online = new Set<string>();
  const ips = Array.from({ length: 254 }, (_, i) => `${SUBNET}.${i + 1}`);
  // 64 at a time keeps it to about 4 seconds without flooding the network.
  for (let i = 0; i < ips.length; i += 64) {
    await Promise.all(
      ips.slice(i, i + 64).map((ip) =>
        run("ping", ["-c", "1", "-W", "1", "-n", ip])
          .then(() => online.add(ip))
          .catch(() => {}),
      ),
    );
  }
  return online;
}

async function neighbours(): Promise<{ ip: string; mac: string; reachable: boolean }[]> {
  const { stdout } = await run("ip", ["-j", "neigh", "show"]);
  return (JSON.parse(stdout) as { dst: string; lladdr?: string; state?: string[] }[])
    .filter((n) => n.lladdr && n.dst.startsWith(`${SUBNET}.`))
    .map((n) => ({ ip: n.dst, mac: n.lladdr!.toLowerCase(), reachable: n.state?.includes("REACHABLE") ?? false }));
}

async function piholeDevices(): Promise<PiholeRow[]> {
  try {
    const { stdout } = await run("sudo", [
      "-n", "pihole-FTL", "sqlite3", "-json", "/etc/pihole/pihole-FTL.db",
      "SELECT n.hwaddr AS mac, n.macVendor AS vendor, n.firstSeen AS firstSeen, a.ip AS ip, a.name AS name, a.lastSeen AS lastSeen " +
        "FROM network n LEFT JOIN network_addresses a ON a.network_id = n.id",
    ]);
    return JSON.parse(stdout || "[]");
  } catch {
    return [];
  }
}

/** Asks the router for a device's name; gives up quickly. */
async function routerName(ip: string): Promise<string | null> {
  const resolver = new Resolver({ timeout: 800, tries: 1 });
  resolver.setServers([ROUTER]);
  try {
    const [name] = await resolver.reverse(ip);
    return name?.replace(/\.(lan|local|home)$/i, "") ?? null;
  } catch {
    return null;
  }
}

async function readLabels(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await fs.readFile(LABELS_FILE, "utf8"));
  } catch {
    return {};
  }
}

export async function setDeviceLabel(mac: string, label: string) {
  const labels = await readLabels();
  if (label.trim()) labels[mac.toLowerCase()] = label.trim().slice(0, 40);
  else delete labels[mac.toLowerCase()];
  await fs.mkdir(path.dirname(LABELS_FILE), { recursive: true });
  await fs.writeFile(LABELS_FILE, JSON.stringify(labels, null, 2));
}

/** Phones and tablets use made-up ("private") MAC addresses: the second hex digit is 2, 6, A or E. */
const isPrivateMac = (mac: string) => /^.[26ae]/i.test(mac);

function guessKind(ip: string, vendor: string | null, mac: string): NetworkDevice["kind"] {
  if (ip === config.pc.host) return "pc";
  if (ip === ROUTER) return "router";
  const v = vendor ?? "";
  if (/raspberry/i.test(v)) return "pi";
  if (/apple|samsung|xiaomi|oneplus|huawei|google|motorola|oppo|vivo|realme|honor|nothing/i.test(v)) return "phone";
  if (/lg electronics|sony|tcl|hisense|roku|amazon|philips|vestel/i.test(v)) return "tv";
  if (/intel|realtek|micro-star|asustek|gigabyte|dell|lenovo|hewlett|liteon|azurewave/i.test(v)) return "computer";
  if (isPrivateMac(mac)) return "phone";
  return "other";
}

/** The Pi doesn't show up in its own neighbour table, so add it from its interfaces. */
function self(): { ip: string; mac: string } | null {
  for (const addresses of Object.values(os.networkInterfaces())) {
    const v4 = addresses?.find((a) => a.family === "IPv4" && a.address.startsWith(`${SUBNET}.`));
    if (v4) return { ip: v4.address, mac: v4.mac.toLowerCase() };
  }
  return null;
}

export async function scanNetwork(): Promise<NetworkDevice[]> {
  const [online, pihole, labels] = await Promise.all([pingSweep(), piholeDevices(), readLabels()]);
  const neigh = await neighbours();
  const me = self();

  const byMac = new Map<string, NetworkDevice>();
  const now = Date.now() / 1000;

  const upsert = (mac: string, ip: string, extra: Partial<NetworkDevice>) => {
    const existing = byMac.get(mac);
    const device: NetworkDevice = existing ?? {
      mac,
      ip,
      name: null,
      vendor: null,
      label: labels[mac] ?? null,
      kind: "other",
      online: false,
      firstSeen: null,
      lastSeen: null,
      isNew: false,
    };
    for (const [key, value] of Object.entries(extra)) {
      if (value !== null && value !== undefined && value !== "") (device as unknown as Record<string, unknown>)[key] = value;
    }
    byMac.set(mac, device);
  };

  for (const row of pihole) {
    if (!row.ip?.startsWith(`${SUBNET}.`) || !/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(row.mac)) continue;
    upsert(row.mac.toLowerCase(), row.ip, { vendor: row.vendor, name: row.name, firstSeen: row.firstSeen, lastSeen: row.lastSeen });
  }
  for (const n of neigh) upsert(n.mac, n.ip, { ip: n.ip, online: online.has(n.ip) || n.reachable, lastSeen: now });
  if (me) upsert(me.mac, me.ip, { ip: me.ip, online: true, kind: "pi", lastSeen: now });

  const devices = [...byMac.values()].filter((d) => d.online || (d.lastSeen ?? 0) > now - 7 * 86400);
  await Promise.all(
    devices.map(async (d) => {
      if (!d.name) d.name = await routerName(d.ip);
      if (d.kind === "other") d.kind = guessKind(d.ip, d.vendor, d.mac);
      d.isNew = d.firstSeen !== null && d.firstSeen > now - 86400;
    }),
  );

  // Online first, then by address.
  const ipNumber = (ip: string) => Number(ip.split(".").pop());
  return devices.sort((a, b) => Number(b.online) - Number(a.online) || ipNumber(a.ip) - ipNumber(b.ip));
}
