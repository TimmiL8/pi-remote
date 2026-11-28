import { config } from "../config";
import { runOnPc } from "../lib/ssh";
import type { ProcessDefinition } from "./types";
import type { FieldOption, InfoItem } from "../../shared/types";

const SERVER_DIR = `${config.pc.home}/games/valheim-server`;
const SAVE_DIR = `${config.pc.home}/.config/unity3d/IronGate/Valheim`;
const STEAMCMD = `${config.pc.home}/steamcmd/steamcmd.sh`;
const PORT = 2456;

const PRESETS: FieldOption[] = [
  { value: "normal", label: "Normal", description: "The game as designed" },
  { value: "casual", label: "Casual", description: "Relaxed: weaker enemies, no raids" },
  { value: "easy", label: "Easy", description: "Enemies deal less damage" },
  { value: "hard", label: "Hard", description: "Tougher enemies, more raids" },
  { value: "hardcore", label: "Hardcore", description: "Lose items on death, no map" },
  { value: "immersive", label: "Immersive", description: "No map, no portals for metal" },
  { value: "hammer", label: "Hammer", description: "Build freely, no enemies" },
];

const SAVE_INTERVALS: FieldOption[] = [
  { value: "300", label: "5 min", description: "Safest, tiny lag spike each save" },
  { value: "600", label: "10 min" },
  { value: "900", label: "15 min" },
  { value: "1800", label: "30 min", description: "Valheim's default" },
];

const WORLD_NAME = /^(cloud:)?[A-Za-z0-9_-]{1,40}$/;

/** Steam Cloud worlds: the folder name contains your Steam user id, so it's found with a glob. */
const CLOUD_GLOB = `${config.pc.home}/.local/share/Steam/userdata/*/892970/remote/worlds`;
/** Wizard values for Cloud worlds start with this; local worlds are just the name. */
const CLOUD_PREFIX = "cloud:";

const worldName = (value: string) => value.replace(CLOUD_PREFIX, "");

/**
 * Saved worlds on the PC, newest first, from local saves and Steam Cloud.
 * Valheim has two save formats:
 *   old: <name>.fwl + <name>.db    new: <name>/_main.<n>.fwl2 + .db2 (+ chunks)
 * Old worlds are converted to the new format the first time a new server loads them.
 */
async function listWorlds(): Promise<FieldOption[]> {
  // Prints: source, name, last saved (unix time), size in bytes, in-game name — tab separated.
  const result = await runOnPc(`
    title() { head -c 200 "$1" | strings -n 3 | head -1; }
    list() {
      cd "$2" 2>/dev/null || return
      for f in *.fwl; do
        n="\${f%.fwl}"
        [ -e "$n.db" ] || continue
        case "$n" in *_backup*) continue;; esac
        printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$1" "$n" "$(stat -c %Y "$f")" "$(stat -c %s "$n.db")" "$(title "$f")"
      done
      for d in */; do
        d="\${d%/}"
        case "$d" in *_backup*) continue;; esac
        latest=$(ls -t "$d"/_main.*.fwl2 2>/dev/null | head -1)
        [ -n "$latest" ] || continue
        printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$1" "$d" "$(stat -c %Y "$latest")" "$(du -sb "$d" | cut -f1)" "$(title "$latest")"
      done
    }
    list local '${SAVE_DIR}/worlds_local'
    for cloud in ${CLOUD_GLOB}; do list cloud "$cloud"; done`);

  // A world can exist in both formats after conversion; keep the newest save.
  const worlds = new Map<string, { cloud: boolean; name: string; modified: number; size: number; title: string }>();
  for (const line of result.output.split("\n")) {
    const [source, name, modified, size, title] = line.split("\t");
    if (!name || !modified) continue;
    const cloud = source === "cloud";
    const value = cloud ? CLOUD_PREFIX + name : name;
    const existing = worlds.get(value);
    if (!existing || Number(modified) > existing.modified) {
      worlds.set(value, { cloud, name, modified: Number(modified), size: Number(size), title: title || name });
    }
  }

  return [...worlds]
    .sort(([, a], [, b]) => b.modified - a.modified)
    .map(([value, w]) => {
      const date = new Date(w.modified * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      const mb = (w.size / 1024 / 1024).toFixed(1);
      const where = w.cloud ? "☁ Steam Cloud" : "Local";
      const file = w.title !== w.name ? ` · file ${w.name}` : "";
      return { value, label: w.title, description: `${where} · saved ${date} · ${mb} MB${file}` };
    });
}

/**
 * The server only loads local worlds, so a Cloud world is copied into local saves first.
 * The Cloud copy is left as it is.
 */
async function copyCloudWorld(name: string): Promise<string | null> {
  const result = await runOnPc(`
    set -e
    local_dir='${SAVE_DIR}/worlds_local'
    if ls "$local_dir/${name}"/_main.*.fwl2 "$local_dir/${name}.fwl" >/dev/null 2>&1; then
      echo "EXISTS"; exit 0
    fi
    for cloud in ${CLOUD_GLOB}; do
      if [ -d "$cloud/${name}" ]; then
        mkdir -p "$local_dir/${name}"
        cp -a "$cloud/${name}/." "$local_dir/${name}/"
        echo "COPIED"; exit 0
      elif [ -e "$cloud/${name}.fwl" ]; then
        cp -a "$cloud/${name}.fwl" "$cloud/${name}.db" "$local_dir/"
        echo "COPIED"; exit 0
      fi
    done
    echo "MISSING"`);

  if (result.output === "COPIED") return null;
  if (result.output === "EXISTS") {
    return `A local world named "${name}" already exists. Pick the Local one instead, so nothing gets overwritten.`;
  }
  return result.ok ? `Couldn't find "${name}" in Steam Cloud.` : `Copying the world failed: ${result.output}`;
}

/** Lines printed since the server last started. */
function currentRun(lines: string[]): string[] {
  const start = lines.findLastIndex((l) => l.startsWith("Started pi-remote-valheim"));
  return start === -1 ? lines : lines.slice(start);
}

export const valheim: ProcessDefinition = {
  id: "valheim",
  name: "Valheim server",
  icon: "🪓",
  color: "#d9a441",
  description: "Dedicated server for you and your friends",
  unit: "pi-remote-valheim",

  async getFields() {
    return [
      {
        key: "world",
        label: "World",
        step: "World",
        type: "select",
        options: await listWorlds(),
        customLabel: "Create a new world",
        minLength: 1,
        help: "Letters, numbers, - and _ only. A new world is generated on first start.",
      },
      { key: "name", label: "Server name", step: "Server", type: "text", placeholder: "Watermelon", minLength: 1 },
      {
        key: "password",
        label: "Password",
        step: "Server",
        type: "password",
        minLength: 5,
        help: "At least 5 characters, and not part of the server name.",
      },
      {
        key: "public",
        label: "Public",
        step: "Server",
        type: "toggle",
        help: "List it in the in-game server browser. Off: friends join by IP.",
      },
      {
        key: "crossplay",
        label: "Crossplay",
        step: "Server",
        type: "toggle",
        help: "Gives you a 6-digit join code friends can use from anywhere, and lets Xbox / Game Pass players join.",
      },
      { key: "preset", label: "Difficulty", step: "Difficulty", type: "choice", options: PRESETS },
      {
        key: "saveinterval",
        label: "Auto-save every",
        step: "Difficulty",
        type: "choice",
        options: SAVE_INTERVALS,
      },
    ];
  },

  defaults: { world: "", name: "Watermelon", password: "", public: "false", crossplay: "false", preset: "normal", saveinterval: "1800" },

  validate(v) {
    if (!WORLD_NAME.test(v.world ?? "")) return "Pick a world, or enter a name using letters, numbers, - and _.";
    if (!v.name?.trim()) return "Enter a server name.";
    if (v.name.length > 40) return "Server name can be at most 40 characters.";
    if ((v.password ?? "").length < 5) return "Password needs at least 5 characters.";
    if (v.name.toLowerCase().includes(v.password.toLowerCase())) return "Password can't be part of the server name.";
    if (!PRESETS.some((p) => p.value === v.preset)) return "Pick a difficulty.";
    if (!SAVE_INTERVALS.some((i) => i.value === v.saveinterval)) return "Pick how often to auto-save.";
    return null;
  },

  async prepare(v) {
    if (!v.world.startsWith(CLOUD_PREFIX)) return { values: v };
    const name = worldName(v.world);
    const error = await copyCloudWorld(name);
    // From now on it's a local world, so remember it that way.
    return error ? { error, values: v } : { values: { ...v, world: name } };
  },

  buildCommand(v) {
    return {
      cwd: SERVER_DIR,
      env: { LD_LIBRARY_PATH: `${SERVER_DIR}/linux64`, SteamAppId: "892970" },
      exec: [
        // Keeps the PC from going to sleep while the server runs (it auto-sleeps after 30 min idle).
        "systemd-inhibit", "--what=sleep:idle", "--mode=block", "--who=Valheim server", "--why=Friends may be playing",
        `${SERVER_DIR}/valheim_server.x86_64`,
        "-nographics",
        "-batchmode",
        "-name", v.name.trim(),
        "-port", String(PORT),
        "-world", worldName(v.world),
        "-password", v.password,
        "-public", v.public === "true" ? "1" : "0",
        "-savedir", SAVE_DIR,
        "-saveinterval", v.saveinterval,
        ...(v.crossplay === "true" ? ["-crossplay"] : []),
        ...(v.preset !== "normal" ? ["-preset", v.preset] : []),
      ],
      // Ctrl+C makes Valheim save the world before quitting.
      stopSignal: "SIGINT",
      stopTimeoutSec: 90,
    };
  },

  isReady(lines) {
    return currentRun(lines).some((l) => l.includes("Game server connected"));
  },

  getInfo(lines, v) {
    const run = currentRun(lines);
    // Valheim reports the player count in two kinds of periodic lines.
    const players = run.map((l) => l.match(/Connections (\d+) ZDOS|active with (\d+) player/)).findLast(Boolean);
    const joinCode = run.map((l) => l.match(/join code (\d+)/)).findLast(Boolean)?.[1];
    // e.g. "10/23/2026 00:23:31: World save (5/5) done. Total time [60ms]"
    const lastSave = run.map((l) => l.match(/ (\d\d:\d\d):\d\d: World save \(5\/5\) done/)).findLast(Boolean)?.[1];
    const interval = SAVE_INTERVALS.find((i) => i.value === v.saveinterval)?.label ?? "30 min";

    const info: InfoItem[] = [
      { label: "World", value: worldName(v.world) },
      { label: "Players online", value: players?.[1] ?? players?.[2] ?? "0" },
      { label: "Last saved", value: lastSave ? `${lastSave} · every ${interval}` : `Not yet · every ${interval}` },
      { label: "Server name", value: v.name },
      { label: "Password", value: v.password, secret: true, copy: true },
      { label: "Join from this PC", value: `127.0.0.1:${PORT}`, copy: true },
      { label: "Join from home Wi-Fi", value: `${config.pc.host}:${PORT}`, copy: true },
    ];
    if (v.crossplay === "true") {
      info.push({ label: "Join code", value: joinCode ?? "Waiting…", copy: joinCode !== undefined });
    }
    if (v.preset && v.preset !== "normal") info.push({ label: "Difficulty", value: v.preset });
    return info;
  },

  restart: {
    label: "Save & restart",
    confirm: "Save the world and restart? Players get disconnected for about 30 seconds.",
  },

  getHelp(v) {
    return [
      "In Valheim: Start game → pick your character → Join game → Join IP. Enter an address (or the join code), then the password.",
      "Playing on this PC? Use 127.0.0.1:2456. Another computer at home? Use the Wi-Fi address.",
      v.crossplay === "true"
        ? "Friends outside your home can join with the 6-digit join code — it changes every time the server starts."
        : "Want friends outside your home to join? Restart with Crossplay on to get a 6-digit join code.",
      "To save without kicking anyone: press F5 in-game and type save (admins only — your Steam account is an admin).",
    ];
  },

  cleanLog(line) {
    // Unity adds a "(Filename: …)" line after almost every message.
    if (line.startsWith("(Filename:") || line.trim() === "") return null;
    // systemd prints the full command line, password included, when it starts/stops the server.
    return line.replace(/-password ("(?:[^"\\]|\\.)*"|\S+)/, "-password •••••");
  },

  async isInstalled() {
    const result = await runOnPc(`test -x '${SERVER_DIR}/valheim_server.x86_64'`);
    return result.ok;
  },

  update: {
    label: "Update server",
    command: {
      exec: [STEAMCMD, "+force_install_dir", SERVER_DIR, "+login", "anonymous", "+app_update", "896660", "validate", "+quit"],
    },
  },
};
