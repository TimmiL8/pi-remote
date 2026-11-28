import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { config } from "../config";
import { runOnPc, runOnPcBinary } from "./ssh";
import { shellQuote } from "./units";
import type { Game, GamesOverview, RunResult, RunningGame } from "../../shared/types";

const HOME = config.pc.home;
const STEAM = `${HOME}/.local/share/Steam`;
const HEROIC = `${HOME}/.config/heroic`;

/** Epic games launched through Heroic. Only Rocket League, as asked. */
const HEROIC_GAMES = [{ appName: "Sugar", runner: "legendary" }];

/** Steam "apps" that aren't games. */
const NOT_GAMES = /^(Proton|Steam Linux Runtime|Steamworks Common Redistributables|SteamVR)/;

const COVER_CACHE = path.join(os.homedir(), ".cache", "pi-remote", "covers");

// One SSH call gathers everything; each section starts with a "## NAME" line.
const LIST_COMMAND = String.raw`
echo "## STEAM"
for lib in $(grep -h '"path"' ${STEAM}/steamapps/libraryfolders.vdf | awk -F'"' '{print $4}'); do
  for f in "$lib"/steamapps/appmanifest_*.acf; do
    [ -e "$f" ] || continue
    printf '%s\t%s\n' "$(grep -m1 '"appid"' "$f" | awk -F'"' '{print $4}')" "$(grep -m1 '"name"' "$f" | awk -F'"' '{print $4}')"
  done
done
echo "## PLAYED"
for f in ${STEAM}/userdata/*/config/localconfig.vdf; do
  awk '/^[[:space:]]*"[0-9]+"[[:space:]]*$/ { gsub(/[[:space:]"]/, ""); id = $0 }
       /"LastPlayed"/ { gsub(/"/, "", $2); print id "\t" $2 }' "$f"
done
echo "## HEROIC_TIMES"
cat ${HEROIC}/store/timestamp.json 2>/dev/null
`;

function sections(output: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of output.split(/^## /m).slice(1)) {
    const newline = part.indexOf("\n");
    result[part.slice(0, newline).trim()] = part.slice(newline + 1);
  }
  return result;
}

async function heroicGame(appName: string, lastPlayedIso?: string): Promise<Game | null> {
  const result = await runOnPc(`cat ${shellQuote(`${HEROIC}/legendaryConfig/legendary/metadata/${appName}.json`)}`);
  if (!result.ok) return null;
  try {
    const meta = JSON.parse(result.output);
    const images: { type: string; url: string }[] = meta.metadata?.keyImages ?? [];
    const tall = images.find((i) => i.type === "DieselGameBoxTall") ?? images[0];
    return {
      id: `epic:${appName}`,
      name: String(meta.app_title ?? appName).replace(/®|™/g, ""),
      store: "epic",
      image: tall ? `${tall.url}?h=600&resize=1&w=400` : "",
      lastPlayed: lastPlayedIso ? Math.round(new Date(lastPlayedIso).getTime() / 1000) : null,
    };
  } catch {
    return null;
  }
}

export async function getRunningGame(names: Map<string, string>): Promise<RunningGame | null> {
  // [0-9] / [R] keep pgrep from matching its own command line.
  const result = await runOnPc(String.raw`
    pid=$(pgrep -o -f 'SteamLaunch AppId=[0-9]')
    if [ -n "$pid" ]; then
      echo "steam $(tr '\0' ' ' < /proc/$pid/cmdline | grep -o 'AppId=[0-9]*' | cut -d= -f2) $(ps -o etimes= -p $pid)"
    fi
    pid=$(pgrep -o -f '[R]ocketLeague\.exe')
    [ -n "$pid" ] && echo "epic Sugar $(ps -o etimes= -p $pid)"
    true`);
  if (!result.ok) return null;
  const [store, appId, seconds] = result.output.split("\n")[0]?.trim().split(/\s+/) ?? [];
  if (!store || !appId) return null;
  const id = `${store}:${appId}`;
  return { id, name: names.get(id) ?? "A game", runningSeconds: Number(seconds) || 0 };
}

export async function getGames(): Promise<GamesOverview> {
  const result = await runOnPc(LIST_COMMAND);
  const s = sections(result.output);

  const played = new Map<string, number>();
  for (const line of (s.PLAYED ?? "").split("\n")) {
    const [id, time] = line.split("\t");
    if (id && Number(time) > (played.get(id) ?? 0)) played.set(id, Number(time));
  }

  const games: Game[] = [];
  const seen = new Set<string>();
  for (const line of (s.STEAM ?? "").split("\n")) {
    const [appId, name] = line.split("\t");
    if (!appId || !name || NOT_GAMES.test(name) || seen.has(appId)) continue;
    seen.add(appId);
    games.push({ id: `steam:${appId}`, name, store: "steam", image: `/api/games/cover/${appId}`, lastPlayed: played.get(appId) ?? null });
  }

  let heroicTimes: Record<string, { lastPlayed?: string }> = {};
  try {
    heroicTimes = JSON.parse(s.HEROIC_TIMES || "{}");
  } catch {
    // No play history yet.
  }
  for (const { appName } of HEROIC_GAMES) {
    const game = await heroicGame(appName, heroicTimes[appName]?.lastPlayed);
    if (game) games.push(game);
  }

  // Most recently played first, then never-played games A–Z.
  games.sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || a.name.localeCompare(b.name));
  const running = await getRunningGame(new Map(games.map((g) => [g.id, g.name])));
  return { games, running };
}

export async function launchGame(id: string): Promise<RunResult> {
  const [store, appId] = id.split(":");
  if (store === "steam" && /^\d+$/.test(appId)) {
    // systemd-run puts it in the desktop session, so the game opens on the PC's screen.
    return runOnPc(`systemd-run --user --collect --quiet steam steam://rungameid/${appId}`);
  }
  const heroic = HEROIC_GAMES.find((g) => g.appName === appId);
  if (store === "epic" && heroic) {
    const url = `heroic://launch?appName=${heroic.appName}&runner=${heroic.runner}`;
    return runOnPc(String.raw`
      app=$(ls -t ${HOME}/Desktop/Heroic-*.AppImage ${HOME}/Applications/Heroic*.AppImage 2>/dev/null | head -1)
      [ -n "$app" ] || { echo "Heroic AppImage not found"; exit 1; }
      systemd-run --user --collect --quiet "$app" --no-gui ${shellQuote(url)}`);
  }
  return { ok: false, output: "Unknown game" };
}

/**
 * Quits the running game: every process Steam started for it carries SteamAppId in its
 * environment, so they're all asked to close, then forced after 10 seconds.
 */
export async function quitGame(): Promise<RunResult> {
  return runOnPc(String.raw`
    pids=$(pgrep -f '[R]ocketLeague\.exe')
    id=$(pgrep -o -f 'SteamLaunch AppId=[0-9]' | xargs -r -I{} sh -c "tr '\0' ' ' < /proc/{}/cmdline" | grep -o 'AppId=[0-9]*' | cut -d= -f2)
    if [ -n "$id" ]; then
      pids="$pids $(grep -lz "^SteamAppId=$id$" /proc/[0-9]*/environ 2>/dev/null | cut -d/ -f3)"
    fi
    pids=$(echo $pids)
    [ -n "$pids" ] || { echo "No game is running"; exit 0; }
    kill -TERM $pids 2>/dev/null
    for i in $(seq 1 10); do sleep 1; alive=$(ps -o pid= -p $(echo $pids | tr ' ' ,) 2>/dev/null); [ -z "$alive" ] && break; done
    [ -n "$alive" ] && kill -KILL $alive 2>/dev/null
    echo "Game closed"`);
}

/**
 * Steam's own cover art (portrait 600×900), copied from the PC once and cached on the Pi.
 * Falls back to the landscape header for games without a portrait cover.
 */
// Covers load in a burst when the Games page opens; let only two at a time use the PC
// connection, so the rest of the app stays responsive.
let coversLoading = 0;
const coverQueue: (() => void)[] = [];

export async function getCover(appId: string): Promise<Buffer | null> {
  if (!/^\d+$/.test(appId)) return null;
  if (coversLoading >= 2) await new Promise<void>((resolve) => coverQueue.push(resolve));
  coversLoading++;
  try {
    return await loadCover(appId);
  } finally {
    coversLoading--;
    coverQueue.shift()?.();
  }
}

async function loadCover(appId: string): Promise<Buffer | null> {
  const cached = path.join(COVER_CACHE, `${appId}.jpg`);
  try {
    return await fs.readFile(cached);
  } catch {
    // Not cached yet.
  }
  const dir = `${STEAM}/appcache/librarycache/${appId}`;
  const result = await runOnPcBinary(
    `f=$(find ${dir} \\( -name 'library_600x900*.jpg' -o -name 'library_capsule*.jpg' \\) 2>/dev/null | head -1); ` +
      `[ -n "$f" ] || f=$(find ${dir} -name 'header*.jpg' 2>/dev/null | head -1); [ -n "$f" ] && cat "$f"`,
  );
  if (!result.ok) return null;
  await fs.mkdir(COVER_CACHE, { recursive: true });
  await fs.writeFile(cached, result.data);
  return result.data;
}
