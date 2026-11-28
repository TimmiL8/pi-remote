import { bashJob, lastMatch, type JobDefinition } from "./types";
import type { InfoItem } from "../../shared/types";

// Ookla's official CLI (speedtest.net), installed on first use. It prints one JSON object
// per line: progress events while testing, then a final "result".
const SCRIPT = String.raw`
set -euo pipefail
BIN="$HOME/.local/bin/speedtest"
if [ ! -x "$BIN" ]; then
  echo "Installing the Speedtest CLI…"
  mkdir -p "$HOME/.local/bin"
  curl -fsSL https://install.speedtest.net/app/cli/ookla-speedtest-1.2.0-linux-x86_64.tgz | tar xz -C "$HOME/.local/bin" speedtest
fi
"$BIN" --accept-license --accept-gdpr --format=jsonl --progress=yes
`;

interface SpeedEvent {
  type: string;
  ping?: { latency: number; jitter: number; progress?: number };
  download?: { bandwidth: number; progress?: number };
  upload?: { bandwidth: number; progress?: number };
  isp?: string;
  server?: { name: string; location: string };
  result?: { url: string };
}

/** Bytes per second → megabits per second. */
const mbps = (bandwidth: number) => Math.round((bandwidth * 8) / 1e6);

function lastEvent(lines: string[], type?: string): SpeedEvent | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].startsWith("{")) continue;
    try {
      const event = JSON.parse(lines[i]) as SpeedEvent;
      if (!type || event.type === type) return event;
    } catch {
      // Not JSON.
    }
  }
  return null;
}

export const speedtest: JobDefinition = {
  id: "speedtest",
  name: "Speed test",
  icon: "🚀",
  color: "#0090ff",
  description: "Internet speed of your PC (wired)",
  instant: true,

  async getFields() {
    return [];
  },
  defaults: {},
  validate: () => null,
  title: () => "Speed test",

  buildCommand() {
    return bashJob(SCRIPT);
  },

  progress(lines) {
    if (lastMatch(lines, /^Installing/)) return { percent: null, text: "Installing the Speedtest CLI…" };
    const event = lastEvent(lines);
    // Ping, download and upload each take about a third of the test.
    if (event?.type === "ping") return { percent: (event.ping?.progress ?? 0) * 10, text: `Ping ${event.ping!.latency.toFixed(0)} ms` };
    if (event?.type === "download") {
      return { percent: 10 + (event.download!.progress ?? 0) * 45, text: `↓ ${mbps(event.download!.bandwidth)} Mbps` };
    }
    if (event?.type === "upload") {
      return { percent: 55 + (event.upload!.progress ?? 0) * 45, text: `↑ ${mbps(event.upload!.bandwidth)} Mbps` };
    }
    return { percent: null, text: "Finding the best server…" };
  },

  headline(lines) {
    const r = lastEvent(lines, "result");
    return r ? `${mbps(r.download!.bandwidth)} ↓ · ${mbps(r.upload!.bandwidth)} ↑ Mbps · ${r.ping!.latency.toFixed(0)} ms` : null;
  },

  result(lines) {
    const r = lastEvent(lines, "result");
    if (!r) {
      const error = lines.findLast((l) => /error/i.test(l));
      return error ? [{ label: "Error", value: error }] : [];
    }
    const items: InfoItem[] = [
      { label: "Download", value: `${mbps(r.download!.bandwidth)} Mbps` },
      { label: "Upload", value: `${mbps(r.upload!.bandwidth)} Mbps` },
      { label: "Ping", value: `${r.ping!.latency.toFixed(1)} ms` },
      { label: "Jitter", value: `${r.ping!.jitter.toFixed(1)} ms` },
      { label: "Provider", value: r.isp ?? "—" },
      { label: "Server", value: r.server ? `${r.server.name}, ${r.server.location}` : "—" },
    ];
    if (r.result?.url) items.push({ label: "Result link", value: r.result.url, copy: true });
    return items;
  },
};
