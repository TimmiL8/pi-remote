import { runOnPc } from "./ssh";
import type { HardwareSnapshot } from "../../shared/types";

// One SSH call reads everything. CPU usage needs two samples of /proc/stat half a second
// apart. Each section starts with a "## NAME" line.
const COMMAND = String.raw`
echo "## STAT1"; head -1 /proc/stat
sleep 0.5
echo "## STAT2"; head -1 /proc/stat
echo "## CPUNAME"; grep -m1 'model name' /proc/cpuinfo | cut -d: -f2
echo "## FREQ"; cat /sys/devices/system/cpu/cpu*/cpufreq/scaling_cur_freq 2>/dev/null | awk '{ s += $1; n++ } END { if (n) print s / n / 1000 }'
echo "## LOAD"; cat /proc/loadavg
echo "## MEM"; grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo
echo "## GPU"; nvidia-smi --query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,power.limit,fan.speed,clocks.gr --format=csv,noheader,nounits 2>/dev/null
echo "## DISK"; df -B1 --output=target,used,size / /home 2>/dev/null | tail -n +2 | sort -u
echo "## TOP"; ps -eo comm:30,%cpu,rss --sort=-%cpu --no-headers | head -6
echo "## SENSORS"; sensors -j 2>/dev/null
`;

function sections(output: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of output.split(/^## /m).slice(1)) {
    const newline = part.indexOf("\n");
    result[part.slice(0, newline).trim()] = part.slice(newline + 1).trim();
  }
  return result;
}

/** From the "cpu  user nice system idle iowait irq softirq steal" line. */
function cpuTimes(line: string) {
  const values = line.split(/\s+/).slice(1).map(Number);
  const idle = values[3] + (values[4] ?? 0);
  return { idle, total: values.reduce((a, b) => a + b, 0) };
}

type SensorChip = Record<string, Record<string, number> | string>;

/** Pulls the "*_input" value of one sensor out of `sensors -j`. */
function sensorValue(chip: SensorChip | undefined, label: string): number | null {
  const entry = chip?.[label];
  if (!entry || typeof entry === "string") return null;
  const key = Object.keys(entry).find((k) => k.endsWith("_input"));
  return key ? entry[key] : null;
}

export async function getHardware(): Promise<HardwareSnapshot | null> {
  const result = await runOnPc(COMMAND, 8000);
  if (!result.ok && !result.output.includes("## STAT2")) return null;
  const s = sections(result.output);

  const a = cpuTimes(s.STAT1 ?? "");
  const b = cpuTimes(s.STAT2 ?? "");
  const usage = b.total > a.total ? (1 - (b.idle - a.idle) / (b.total - a.total)) * 100 : 0;

  let sensors: Record<string, SensorChip> = {};
  try {
    sensors = JSON.parse(s.SENSORS || "{}");
  } catch {
    // sensors not available.
  }
  const chip = (prefix: string) => Object.entries(sensors).find(([name]) => name.startsWith(prefix))?.[1];

  const mem = Object.fromEntries(
    (s.MEM ?? "").split("\n").map((l) => {
      const [key, value] = l.split(":");
      return [key, Number.parseInt(value) / 1024];
    }),
  );

  const gpuParts = (s.GPU ?? "").split(",").map((p) => p.trim());
  const gpu =
    gpuParts.length >= 9
      ? {
          name: gpuParts[0].replace(/^NVIDIA GeForce /, ""),
          usage: Number(gpuParts[1]),
          temp: Number(gpuParts[2]),
          memUsedMb: Number(gpuParts[3]),
          memTotalMb: Number(gpuParts[4]),
          powerW: Number(gpuParts[5]),
          powerLimitW: Number(gpuParts[6]),
          fan: Number(gpuParts[7]),
          clockMhz: Number(gpuParts[8]),
        }
      : null;

  const temps = [
    { label: "SSD", value: sensorValue(chip("nvme"), "Composite") },
    { label: "RAM", value: sensorValue(chip("spd5118"), "temp1") },
    { label: "Motherboard", value: sensorValue(chip("acpitz"), "temp1") },
    { label: "Wi-Fi card", value: sensorValue(chip("iwlwifi"), "temp1") },
  ].filter((t): t is { label: string; value: number } => t.value !== null);

  return {
    cpu: {
      name: (s.CPUNAME ?? "CPU").trim().replace(/\(R\)|\(TM\)|CPU|Processor/g, "").replace(/\s+/g, " ").trim(),
      usage: Math.round(usage),
      temp: sensorValue(chip("coretemp"), "Package id 0"),
      freqMhz: s.FREQ ? Math.round(Number(s.FREQ)) : null,
      load: (s.LOAD ?? "").split(" ").slice(0, 3).map(Number),
    },
    gpu,
    ram: {
      usedMb: Math.round(mem.MemTotal - mem.MemAvailable),
      totalMb: Math.round(mem.MemTotal),
      swapUsedMb: Math.round(mem.SwapTotal - mem.SwapFree),
    },
    // "/" and "/home" are often the same drive (Btrfs); show it once.
    disks: (s.DISK ?? "")
      .split("\n")
      .map((l) => l.trim().split(/\s+/))
      .filter((p) => p.length === 3)
      .map(([mount, used, size]) => ({ mount, used: Number(used), total: Number(size) }))
      .filter((d, i, all) => all.findIndex((o) => o.used === d.used && o.total === d.total) === i),
    temps,
    topProcesses: (s.TOP ?? "")
      .split("\n")
      .map((l) => l.trim().match(/^(.+?)\s+([\d.]+)\s+(\d+)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => ({ name: m[1].trim(), cpu: Number(m[2]), memMb: Math.round(Number(m[3]) / 1024) })),
  };
}
