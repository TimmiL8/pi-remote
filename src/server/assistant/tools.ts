import { APPS, closeApp, findApp, listInstalledApps, openApps, type App } from "../lib/apps";
import { deleteCustomShortcut, listCustomShortcuts, saveCustomShortcut } from "../lib/custom-shortcuts";
import { getGames, launchGame, quitGame } from "../lib/games";
import { getReady } from "../lib/get-ready";
import { getHardware } from "../lib/hardware";
import { getMediaState, isMediaAction, runMediaAction, setVolume } from "../lib/media";
import { scanNetwork } from "../lib/network";
import { takeScreenshot } from "../lib/screenshot";
import { runOnPc } from "../lib/ssh";
import { cancelStopTimer, getUnitLogs, getUnitStatus, stopUnit } from "../lib/units";
import { placeWindows, type Area, type Monitor, type Placement } from "../lib/windows";
import { wakePc } from "../lib/wol";
import { getValues } from "../lib/process-values";
import { startProcess } from "../processes";
import { valheim } from "../processes/valheim";
import { shortcuts } from "../shortcuts";
import { lookAt } from "./brains";
import { runSteps } from "./executor";
import type { Game, RunResult, ShortcutStep } from "../../shared/types";

// What the assistant can do. Each tool is a thin wrapper around a feature the app already has,
// so the model only picks actions and fills in arguments; it never writes shell commands.

type Args = Record<string, unknown>;

export interface Tool {
  name: string;
  description: string;
  /** JSON Schema of the arguments, in the format Ollama expects. */
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  /** Turns the PC on first (and waits for the desktop) if it's off. */
  needsPc: boolean;
  /** Only offered to the PC's big model: questions and analysis, which the small one handles badly. */
  pcBrainOnly?: boolean;
  /** Can't be a step of a custom shortcut (e.g. it needs a model to make sense of its result). */
  notInShortcuts?: boolean;
  run(args: Args): Promise<ToolResult>;
}

export interface ToolResult extends RunResult {
  /** Where to put the window this tool opened. The agent arranges them all at once, after the tools ran. */
  placement?: Placement;
}

/** The apps the model is told about by id; any other installed app works too, by name. */
const APP_IDS = APPS.map((a) => a.id);
const APP_TARGET = `App id (${APP_IDS.join(", ")}) or the name of any other installed app`;

/** Lowercase letters and digits only, so "Rocket League®" matches "rocket league". */
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Best match for `query` among `items` by name, or null. Exact → starts with → contains → shared words. */
function fuzzyFind<T>(query: string, items: T[], name: (item: T) => string): T | null {
  const q = normalize(query);
  if (!q) return null;
  const scored = items.map((item) => {
    const n = normalize(name(item));
    let score = 0;
    if (n === q) score = 100;
    else if (n.startsWith(q)) score = 80;
    else if (n.includes(q)) score = 60;
    else if (q.includes(n)) score = 50;
    else {
      const words = q.split(" ");
      score = (words.filter((w) => w.length > 1 && n.split(" ").includes(w)).length / words.length) * 40;
    }
    return { item, score };
  });
  const best = scored.sort((a, b) => b.score - a.score)[0];
  return best && best.score >= 20 ? best.item : null;
}

/** The game library is read from the PC; cached for a minute, since it rarely changes. */
let gamesCache: { at: number; games: Game[] } | null = null;
async function listGames(): Promise<Game[]> {
  if (gamesCache && Date.now() - gamesCache.at < 60_000) return gamesCache.games;
  const { games } = await getGames();
  if (games.length) gamesCache = { at: Date.now(), games };
  return games;
}

function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  // Small models sometimes send a JSON array as a string.
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return value.split(",").map((s) => s.trim());
    }
  }
  return value === undefined || value === null ? [] : [value];
}

const MONITOR = { type: "string", enum: ["top", "bottom"] };
const AREA = { type: "string", enum: ["full", "left", "right"], description: "full monitor, or its left/right half (split screen)" };

/** Window placement for an app or a game. Games are found by their name in the window title. */
async function placementFor(target: unknown, monitor: unknown, area: unknown): Promise<Placement> {
  // Neither given: just bring the window to the front where it is.
  const where = monitor || area
    ? { monitor: (monitor === "top" ? "top" : "bottom") as Monitor, area: (area === "left" || area === "right" ? area : "full") as Area }
    : {};
  const app = await resolveApp(target);
  if (app) return { label: app.name, windowClass: app.windowClass.source, ...where };
  const game = fuzzyFind(String(target ?? ""), await listGames(), (g) => g.name);
  const name = game?.name ?? String(target);
  return { label: name, title: name, ...where };
}

const shortcut = (id: string) => shortcuts.find((s) => s.id === id)!.run();

/** Finds an app by id or name ("discord" → Vesktop, "telegram" → Telegram), among all installed apps. */
async function resolveApp(value: unknown): Promise<App | null> {
  const text = String(value ?? "");
  const aliases: Record<string, string> = { discord: "vesktop", music: "youtube-music", youtube: "youtube-music", browser: "firefox", terminal: "kitty", files: "dolphin" };
  const known = findApp(aliases[normalize(text)] ?? text);
  if (known) return known;
  const installed = await listInstalledApps();
  return installed.find((a) => a.id === text) ?? fuzzyFind(text, installed, (a) => a.name);
}

/** Megabytes as "1.2 GB" / "340 MB". */
const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);

export const TOOLS: Tool[] = [
  {
    name: "turn_on_pc",
    description: "Turn the PC on (Wake-on-LAN). Other PC tools already do this automatically when needed.",
    parameters: { type: "object", properties: {} },
    needsPc: false,
    run: () => wakePc(),
  },
  {
    name: "pc_power",
    description: "Lock the screen, put the PC to sleep, or restart it.",
    parameters: { type: "object", properties: { action: { type: "string", enum: ["lock", "sleep", "restart"] } }, required: ["action"] },
    needsPc: false,
    run: async ({ action }) =>
      ["lock", "sleep", "restart"].includes(String(action)) ? shortcut(String(action)) : { ok: false, output: `Unknown action ${action}` },
  },
  {
    name: "pc_status",
    description: "How long the PC has been up and its RAM use.",
    parameters: { type: "object", properties: {} },
    needsPc: false,
    pcBrainOnly: true,
    run: () => shortcut("status"),
  },
  {
    name: "get_ready",
    description: "Only when the user says \"get ready\": turns the PC on and opens YouTube Music and Vesktop. Not for opening apps otherwise.",
    parameters: { type: "object", properties: {} },
    needsPc: false,
    run: () => getReady(),
  },
  {
    name: "open",
    description:
      "Open one app or start one game on the PC. Call it once per app/game. " +
      "Only if the user says where it should go, also give monitor and area; it's moved there once its window appears. " +
      "Otherwise leave them out: the window is just brought to the front where it is.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: `${APP_TARGET}, or a game name` },
        monitor: MONITOR,
        area: AREA,
      },
      required: ["target"],
    },
    needsPc: true,
    async run({ target, monitor, area }) {
      const app = await resolveApp(target);
      // Apps always get a placement: an app that was already running (e.g. minimized to the tray)
      // doesn't show itself when launched again, so its window is brought to the front.
      if (app) return { ...(await openApps([app])), placement: await placementFor(target, monitor, area) };
      const placement = monitor || area ? await placementFor(target, monitor, area) : undefined;

      const games = await listGames();
      const game = fuzzyFind(String(target ?? ""), games, (g) => g.name);
      if (!game) {
        return { ok: false, output: `There's no app or game called "${target}" on the PC.` };
      }
      const result = await launchGame(game.id);
      return result.ok ? { ok: true, output: `Launching ${game.name}.`, placement } : result;
    },
  },
  {
    name: "close_app",
    description: "Close a desktop app on the PC.",
    parameters: { type: "object", properties: { app: { type: "string", description: APP_TARGET } }, required: ["app"] },
    needsPc: true,
    async run({ app }) {
      const found = await resolveApp(app);
      return found ? closeApp(found) : { ok: false, output: `There's no app called "${app}" on the PC.` };
    },
  },
  {
    name: "quit_game",
    description: "Close the game that's running.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    run: () => quitGame(),
  },
  {
    name: "arrange_windows",
    description:
      "Move windows that are already open to a monitor. For apps/games you're opening now, use open's monitor/area instead.",
    parameters: {
      type: "object",
      properties: {
        placements: {
          type: "array",
          items: {
            type: "object",
            properties: { target: { type: "string", description: `${APP_TARGET}, or a game name` }, monitor: MONITOR, area: AREA },
            required: ["target", "monitor"],
          },
        },
      },
      required: ["placements"],
    },
    needsPc: true,
    async run({ placements }) {
      const list = await Promise.all(
        asList(placements).map((raw) => {
          const p = (typeof raw === "object" && raw ? raw : {}) as Args;
          return placementFor(p.target, p.monitor, p.area);
        }),
      );
      return list.length ? placeWindows(list, 5) : { ok: false, output: "Nothing to arrange." };
    },
  },
  {
    name: "media",
    description: "Control music/video playing on the PC.",
    parameters: { type: "object", properties: { action: { type: "string", enum: ["play-pause", "next", "previous", "mute"] } }, required: ["action"] },
    needsPc: true,
    run: async ({ action }) => (isMediaAction(String(action)) ? runMediaAction(String(action) as never) : { ok: false, output: "Unknown action" }),
  },
  {
    name: "set_volume",
    description: "Set the PC's volume, 0–100.",
    parameters: { type: "object", properties: { percent: { type: "number" } }, required: ["percent"] },
    needsPc: true,
    async run({ percent }) {
      const value = Number(percent);
      if (!Number.isFinite(value)) return { ok: false, output: "Volume must be a number" };
      const result = await setVolume(value);
      return result.ok ? { ok: true, output: `Volume set to ${Math.round(value)}%.` } : result;
    },
  },
  {
    name: "start_valheim_server",
    description:
      "Start the Valheim dedicated server. Every option is optional: what's left out keeps the value from last time. " +
      "If it's already running, stop it first.",
    parameters: {
      type: "object",
      properties: {
        world: { type: "string", description: "World name; a new name creates a new world" },
        name: { type: "string", description: "Server name" },
        password: { type: "string", description: "At least 5 characters" },
        public: { type: "boolean", description: "Listed in the in-game server browser" },
        crossplay: { type: "boolean", description: "Join code for friends anywhere, Xbox players" },
        difficulty: { type: "string", enum: ["normal", "casual", "easy", "hard", "hardcore", "immersive", "hammer"] },
        save_every_minutes: { type: "number", enum: [5, 10, 15, 30] },
      },
    },
    needsPc: true,
    async run(args) {
      if ((await getUnitStatus(valheim.unit)).state !== "stopped") {
        return { ok: false, output: "The Valheim server is already running. Stop it first to change its settings." };
      }
      const values: Record<string, unknown> = {};
      if (args.world) {
        // Match an existing world (local or Steam Cloud) by its in-game name or file name.
        const fields = await valheim.getFields();
        const worlds = fields.find((f) => f.key === "world")?.options ?? [];
        const match = worlds.find((w) => normalize(w.label) === normalize(String(args.world)) || normalize(w.value.replace(/^cloud:/, "")) === normalize(String(args.world)))
          ?? fuzzyFind(String(args.world), worlds, (w) => w.label);
        values.world = match?.value ?? String(args.world).replace(/[^A-Za-z0-9_-]/g, "");
      }
      if (args.name) values.name = String(args.name);
      if (args.password) values.password = String(args.password);
      if (args.public !== undefined) values.public = String(args.public === true || args.public === "true");
      if (args.crossplay !== undefined) values.crossplay = String(args.crossplay === true || args.crossplay === "true");
      if (args.difficulty) values.preset = String(args.difficulty);
      if (args.save_every_minutes) values.saveinterval = String(Number(args.save_every_minutes) * 60);

      const result = await startProcess(valheim, values);
      if (!result.ok) return result;
      const used = { ...valheim.defaults, ...(await getValues(valheim.id)) };
      return {
        ok: true,
        output:
          `Starting the Valheim server: world ${used.world}, name ${used.name}, ` +
          `${used.public === "true" ? "public" : "private"}, crossplay ${used.crossplay === "true" ? "on" : "off"}, ` +
          `difficulty ${used.preset}. It takes about a minute to be joinable.`,
      };
    },
  },
  {
    name: "stop_valheim_server",
    description: "Save the world and stop the Valheim server.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    async run() {
      // A leftover stop timer would otherwise still shut the PC down later.
      await cancelStopTimer(valheim.unit);
      const result = await stopUnit(valheim.unit);
      return result.ok ? { ok: true, output: "Saving the world and stopping the Valheim server." } : result;
    },
  },
  {
    name: "valheim_server_info",
    description: "Whether the Valheim server runs, its world, players online, join code, address. Also lists saved worlds.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    async run() {
      const [status, lines, values, fields] = await Promise.all([
        getUnitStatus(valheim.unit),
        getUnitLogs(valheim.unit, 500),
        getValues(valheim.id),
        valheim.getFields(),
      ]);
      const labels = fields.find((f) => f.key === "world")?.options?.map((w) => w.label) ?? [];
      // The same world can be both local and in Steam Cloud.
      const worlds = [...new Set(labels)].join(", ") || "none";
      if (status.state === "stopped" || status.state === "failed") {
        return { ok: true, output: `The Valheim server is ${status.state}. Saved worlds: ${worlds}.` };
      }
      const info = valheim.getInfo!(lines ?? [], { ...valheim.defaults, ...values })
        .map((i) => `${i.label}: ${i.secret ? "(hidden)" : i.value}`)
        .join("; ");
      return { ok: true, output: `The Valheim server is ${status.state}. ${info}. Saved worlds: ${worlds}.` };
    },
  },
  {
    name: "run_shortcut",
    description: "Run one of the user's own shortcuts by its name.",
    parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    needsPc: false,
    notInShortcuts: true,
    async run({ name }) {
      const list = await listCustomShortcuts();
      const found = fuzzyFind(String(name ?? ""), list, (s) => s.label);
      if (!found) return { ok: false, output: `No shortcut called "${name}". Shortcuts: ${list.map((s) => s.label).join(", ") || "none yet"}` };
      return runSteps(found.steps);
    },
  },

  // ---- Only for the PC's big model ----

  {
    name: "create_shortcut",
    description:
      "Save a new button on the Shortcuts tab that runs a list of tool calls in order, without AI. " +
      "Each step is {tool, args} using the tools you have (not create_shortcut, run_shortcut or look_at_screen). " +
      "Use when the user asks to make, add or save a shortcut/button/routine.",
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "Short button text, 1–3 words" },
        icon: { type: "string", description: "One emoji" },
        description: { type: "string", description: "What it does, in one sentence" },
        steps: {
          type: "array",
          items: { type: "object", properties: { tool: { type: "string" }, args: { type: "object" } }, required: ["tool", "args"] },
        },
      },
      required: ["label", "icon", "steps"],
    },
    needsPc: false,
    pcBrainOnly: true,
    notInShortcuts: true,
    async run({ label, icon, description, steps }) {
      const checked = checkSteps(asList(steps));
      if (typeof checked === "string") return { ok: false, output: checked };
      if (!String(label ?? "").trim()) return { ok: false, output: "The shortcut needs a name." };
      const saved = await saveCustomShortcut({ label: String(label), icon: String(icon ?? ""), description: String(description ?? ""), steps: checked });
      return { ok: true, output: `Saved the shortcut "${saved.label}" with ${checked.length} step(s). It's on the Shortcuts tab.` };
    },
  },
  {
    name: "delete_shortcut",
    description: "Delete one of the user's own shortcuts by its name.",
    parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    needsPc: false,
    pcBrainOnly: true,
    notInShortcuts: true,
    async run({ name }) {
      const found = fuzzyFind(String(name ?? ""), await listCustomShortcuts(), (s) => s.label);
      if (!found) return { ok: false, output: `No shortcut called "${name}".` };
      await deleteCustomShortcut(found.id);
      return { ok: true, output: `Deleted the shortcut "${found.label}".` };
    },
  },
  {
    name: "list_shortcuts",
    description: "The user's own shortcuts and what each one does.",
    parameters: { type: "object", properties: {} },
    needsPc: false,
    pcBrainOnly: true,
    async run() {
      const list = await listCustomShortcuts();
      if (!list.length) return { ok: true, output: "There are no custom shortcuts yet." };
      return { ok: true, output: list.map((s) => `${s.icon} ${s.label}: ${s.description || s.steps.map((st) => st.tool).join(", ")}`).join("\n") };
    },
  },
  {
    name: "look_at_screen",
    description: "Take a screenshot of the PC's monitors and answer a question about what's on them.",
    parameters: { type: "object", properties: { question: { type: "string", description: "What to look for, e.g. \"what's on my screen?\"" } }, required: ["question"] },
    needsPc: true,
    pcBrainOnly: true,
    notInShortcuts: true,
    async run({ question }) {
      // Both monitors stacked: 1280×1440. Bigger images overflow the vision model's context.
      const shot = await takeScreenshot(1440);
      if (!shot.ok) return { ok: false, output: `Couldn't take a screenshot: ${shot.error}` };
      // Both monitors in one image, top one first.
      const answer = await lookAt(shot.data, `This is a screenshot of two monitors stacked vertically (top monitor first). ${question}`);
      return { ok: true, output: answer || "I couldn't make anything out." };
    },
  },
  {
    name: "hardware_status",
    description: "CPU, GPU and RAM use and temperatures, disk space, and what uses the most CPU, right now.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    pcBrainOnly: true,
    async run() {
      const h = await getHardware();
      if (!h) return { ok: false, output: "Couldn't read the PC's sensors." };
      const lines = [
        `CPU ${h.cpu.name}: ${Math.round(h.cpu.usage)}% used${h.cpu.temp !== null ? `, ${Math.round(h.cpu.temp)}°C` : ""}, load ${h.cpu.load.join(" ")}`,
        h.gpu
          ? `GPU ${h.gpu.name}: ${h.gpu.usage}% used, ${h.gpu.temp}°C, VRAM ${size(h.gpu.memUsedMb)} / ${size(h.gpu.memTotalMb)}, ${Math.round(h.gpu.powerW)} W of ${Math.round(h.gpu.powerLimitW)} W, fan ${h.gpu.fan}%`
          : "GPU: no data",
        `RAM ${size(h.ram.usedMb)} / ${size(h.ram.totalMb)}, swap ${size(h.ram.swapUsedMb)}`,
        ...h.disks.map((d) => `Disk ${d.mount}: ${size(d.used / 1048576)} / ${size(d.total / 1048576)}`),
      ];
      return { ok: true, output: lines.join("\n") };
    },
  },
  {
    name: "top_processes",
    description: "The programs using the most CPU and memory on the PC right now.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    pcBrainOnly: true,
    async run() {
      return runOnPc(String.raw`
        echo "%CPU is per core: 100 = one full core; this PC has $(nproc) threads. llama-server/ollama is this assistant itself."
        echo "By CPU (name, %CPU, %MEM):"; ps -eo comm:25,%cpu,%mem --sort=-%cpu --no-headers | head -10
        echo "By memory (name, %CPU, %MEM):"; ps -eo comm:25,%cpu,%mem --sort=-%mem --no-headers | head -10`);
    },
  },
  {
    name: "disk_usage",
    description: "Free space on the PC's drives and the biggest folders in the home folder.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    pcBrainOnly: true,
    async run() {
      // du can take a while on a big home folder; cap it.
      return runOnPc(String.raw`
        df -h --output=target,used,size,avail,pcent -x tmpfs -x devtmpfs -x efivarfs -x squashfs
        big() { timeout 25 du -xsh "$@" 2>/dev/null | sort -rh | head -8 | awk -F'	' '{ print "- " $2 ": " $1 }'; }
        echo "Biggest folders in home:"; big ~/* ~/.[!.]*
        echo "Biggest inside ~/.local/share (Steam games live in ~/.local/share/Steam):"; big ~/.local/share/*`, 60_000);
    },
  },
  {
    name: "network_devices",
    description: "Devices on the home Wi-Fi/network right now: names, kinds, and which ones are new.",
    parameters: { type: "object", properties: {} },
    needsPc: false,
    pcBrainOnly: true,
    async run() {
      const devices = await scanNetwork();
      const online = devices.filter((d) => d.online);
      const lines = online.map((d) => `${d.label ?? d.name ?? d.vendor ?? "Unknown"} (${d.kind}, ${d.ip})${d.isNew ? " NEW" : ""}`);
      return { ok: true, output: `${online.length} online, ${devices.length - online.length} offline:\n${lines.join("\n")}` };
    },
  },
  {
    name: "now_playing",
    description: "What music/video is playing on the PC, and the volume.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    pcBrainOnly: true,
    async run() {
      const { nowPlaying: p, volume } = await getMediaState();
      const vol = volume ? `Volume ${volume.percent}%${volume.muted ? " (muted)" : ""}.` : "";
      if (!p) return { ok: true, output: `Nothing is playing. ${vol}` };
      return { ok: true, output: `${p.status}: ${p.artist ? `${p.artist} — ` : ""}${p.title} (${p.player}). ${vol}` };
    },
  },
  {
    name: "list_apps_and_games",
    description: "Every app and game installed on the PC.",
    parameters: { type: "object", properties: {} },
    needsPc: true,
    pcBrainOnly: true,
    async run() {
      const [apps, games] = await Promise.all([listInstalledApps(), listGames()]);
      return { ok: true, output: `Apps: ${apps.map((a) => a.name).join(", ")}\nGames: ${games.map((g) => g.name).join(", ")}` };
    },
  },
];

export const findTool = (name: string) => TOOLS.find((t) => t.name === name);

/** Checks the steps of a custom shortcut. Returns them cleaned up, or what's wrong. */
export function checkSteps(raw: unknown[]): ShortcutStep[] | string {
  const steps: ShortcutStep[] = [];
  for (const item of raw) {
    const step = (typeof item === "object" && item ? item : {}) as Args;
    const tool = findTool(String(step.tool ?? ""));
    if (!tool) return `Unknown step "${step.tool}".`;
    if (tool.notInShortcuts) return `"${tool.name}" can't be part of a shortcut.`;
    const args = typeof step.args === "object" && step.args ? (step.args as Args) : {};
    steps.push({ tool: tool.name, args });
  }
  return steps.length ? steps : "A shortcut needs at least one step.";
}
