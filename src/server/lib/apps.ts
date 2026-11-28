import { runOnPc } from "./ssh";
import { shellQuote } from "./units";
import type { RunResult } from "../../shared/types";

/** Desktop apps on the PC that the app (and the assistant) can open and arrange. */
export interface App {
  id: string;
  name: string;
  /** Name of the .desktop file, without the extension. */
  desktopId: string;
  /** Matches the window's class in KWin, used to find its window for placing it. */
  windowClass: RegExp;
  /** The app's main process: a path or flatpak id (matched against the command line), or an exact process name. Used to close it. */
  process: string;
}

export const APPS: App[] = [
  { id: "youtube-music", name: "YouTube Music", desktopId: "youtube-music", windowClass: /youtube.?music/i, process: "/usr/bin/youtube-music" },
  { id: "vesktop", name: "Vesktop (Discord)", desktopId: "vesktop", windowClass: /^vesktop$/i, process: "/usr/bin/vesktop" },
  { id: "firefox", name: "Firefox", desktopId: "org.mozilla.firefox", windowClass: /firefox/i, process: "firefox" },
  { id: "steam", name: "Steam", desktopId: "steam", windowClass: /^steam$/i, process: "steam" },
  { id: "obs", name: "OBS Studio", desktopId: "com.obsproject.Studio", windowClass: /obs/i, process: "obs" },
  { id: "vlc", name: "VLC", desktopId: "vlc", windowClass: /^vlc$/i, process: "vlc" },
  { id: "dolphin", name: "Dolphin (files)", desktopId: "org.kde.dolphin", windowClass: /dolphin/i, process: "dolphin" },
  { id: "obsidian", name: "Obsidian", desktopId: "md.obsidian.Obsidian", windowClass: /obsidian/i, process: "md.obsidian.Obsidian" },
  { id: "lutris", name: "Lutris", desktopId: "net.lutris.Lutris", windowClass: /lutris/i, process: "lutris" },
  { id: "kitty", name: "Kitty terminal", desktopId: "kitty", windowClass: /^kitty$/i, process: "kitty" },
];

export const findApp = (id: string) => APPS.find((a) => a.id === id);

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Every app in the PC's menu, from its .desktop files (Steam/Heroic game shortcuts excluded: games
// are launched through their store). Prints: file name, Name=, first word of Exec= — tab separated.
const LIST_APPS = String.raw`
for dir in /usr/share/applications ~/.local/share/applications /var/lib/flatpak/exports/share/applications ~/.local/share/flatpak/exports/share/applications; do
  for f in "$dir"/*.desktop; do
    [ -e "$f" ] || continue
    grep -qE '^(NoDisplay|Hidden)=true' "$f" && continue
    grep -q '^Type=Application' "$f" || continue
    exec=$(grep -m1 '^Exec=' "$f" | cut -d= -f2-)
    case "$exec" in *steam://rungameid*|*heroic://launch*) continue;; esac
    printf '%s\t%s\t%s\n' "$(basename "$f" .desktop)" "$(grep -m1 '^Name=' "$f" | cut -d= -f2-)" "$(echo "$exec" | cut -d" " -f1)"
  done
done`;

/** "org.kde.dolphin" → "dolphin"; "org.telegram.desktop" → "telegram" (a bare "desktop" would match anything). */
function appPart(desktopId: string): string {
  const parts = desktopId.split(".");
  return parts.length > 1 && /^desktop$/i.test(parts.at(-1)!) ? parts.at(-2)! : parts.at(-1)!;
}

let installedCache: { at: number; apps: App[] } | null = null;

/** The apps above, plus every other app installed on the PC. Cached for 5 minutes. */
export async function listInstalledApps(): Promise<App[]> {
  if (installedCache && Date.now() - installedCache.at < 5 * 60_000) return installedCache.apps;
  const result = await runOnPc(LIST_APPS);
  if (!result.ok) return APPS;

  const apps = [...APPS];
  const known = new Set(APPS.map((a) => a.desktopId));
  for (const line of result.output.split("\n")) {
    const [desktopId, name, exec] = line.split("\t");
    if (!desktopId || !name || known.has(desktopId)) continue;
    known.add(desktopId);
    // Flatpaks run as "flatpak run <id>", so their id is what's on the command line.
    const flatpak = exec?.endsWith("flatpak");
    apps.push({
      id: desktopId,
      name,
      desktopId,
      // Window classes are usually the .desktop name or the app's name (e.g. org.telegram.desktop, TelegramDesktop).
      windowClass: new RegExp(`^(${[desktopId, appPart(desktopId), name.replace(/\s+/g, "")].map(escapeRegex).join("|")})$`, "i"),
      process: flatpak ? desktopId : (exec ?? desktopId),
    });
  }
  installedCache = { at: Date.now(), apps };
  return apps;
}

/**
 * Starts apps in the desktop session; an app that's already open is asked to show itself.
 * gtk-launch exits right after starting the app, so ExitType=cgroup keeps the unit (and the app)
 * alive until the app itself exits. A --scope would avoid that too, but loses the desktop's
 * DISPLAY/WAYLAND_DISPLAY and the apps crash.
 * systemd-run returns before gtk-launch has run, so a second later each unit is checked: a launch
 * that failed (e.g. no such app) leaves a failed unit, whose error is reported.
 */
export async function openApps(apps: App[]): Promise<RunResult> {
  const stamp = Date.now();
  const unit = (i: number) => `pi-remote-app-${stamp}-${i}`;
  // Always the full file name: gtk-launch only adds ".desktop" when the id doesn't already end
  // with it, so "org.telegram.desktop" would otherwise not be found.
  const launches = apps.map(
    (a, i) => `systemd-run --user --quiet --unit=${unit(i)} -p ExitType=cgroup gtk-launch ${shellQuote(`${a.desktopId}.desktop`)}`,
  );
  const result = await runOnPc(`
    ${launches.join("\n")}
    sleep 1
    for i in $(seq 0 ${apps.length - 1}); do
      u=pi-remote-app-${stamp}-$i
      if systemctl --user is-failed --quiet $u; then
        echo "FAILED $i $(journalctl --user -u $u -o cat | grep 'gtk-launch:' | tail -1)"
        systemctl --user reset-failed $u
      fi
    done`);

  const failed = result.output.split("\n").filter((l) => l.startsWith("FAILED "));
  if (!result.ok || failed.length) {
    const why = failed.map((l) => {
      const [, i, ...message] = l.split(" ");
      return `${apps[Number(i)].name}: ${message.join(" ") || "the launcher failed"}`;
    });
    return { ok: false, output: `Couldn't open ${why.join("; ") || result.output}` };
  }
  return { ok: true, output: `Opened ${apps.map((a) => a.name).join(" and ")}.` };
}

/** Closes an app the way clicking × would (SIGTERM), so it can save its state. */
export async function closeApp(app: App): Promise<RunResult> {
  // -x for plain names (e.g. "steam" shouldn't match steamwebhelper's arguments), -f for paths and
  // flatpak ids, which are on the command line.
  const flag = /[/.]/.test(app.process) ? "-f" : "-x";
  const result = await runOnPc(`pkill -TERM ${flag} ${shellQuote(app.process)}`);
  return result.ok ? { ok: true, output: `Closed ${app.name}.` } : { ok: true, output: `${app.name} wasn't running.` };
}
