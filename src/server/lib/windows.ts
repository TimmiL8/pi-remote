import { runOnPc } from "./ssh";
import type { RunResult } from "../../shared/types";

// Windows are moved with a small KWin script: on KDE Wayland only the compositor itself can
// move other apps' windows. The script is loaded over D-Bus, runs once and is unloaded; it
// reports back through console.warn, which lands in the user journal.

export type Monitor = "top" | "bottom";
export type Area = "full" | "left" | "right";

export interface Placement {
  /** Shown in the result, e.g. "YouTube Music". */
  label: string;
  /** Regex source matched against the window class… */
  windowClass?: string;
  /** …or text the window title contains (games have unpredictable classes, but their name in the title). */
  title?: string;
  /** Left out: the window stays where it is, it's only un-minimized and brought to the front. */
  monitor?: Monitor;
  area?: Area;
}

const SCRIPT = String.raw`
const RULES = __RULES__;
const TAG = "__TAG__";
// Top monitor = smallest y, so this works whatever the outputs are called.
const outputs = workspace.screens.slice().sort((a, b) => a.geometry.y - b.geometry.y || a.geometry.x - b.geometry.x);
for (const r of RULES) {
  const cls = r.windowClass ? new RegExp(r.windowClass, "i") : null;
  const windows = workspace.windowList().filter((w) => w.normalWindow &&
    ((cls && cls.test(w.resourceClass)) || (r.title && w.caption.toLowerCase().includes(r.title.toLowerCase()))));
  if (!windows.length) { console.warn("PIR " + TAG + " missing " + r.label); continue; }
  for (const w of windows) w.minimized = false;
  // The front window, so an app that was minimized or hidden behind others actually shows up.
  workspace.activeWindow = windows[0];
  if (!r.monitor) { console.warn("PIR " + TAG + " placed " + r.label); continue; }
  const output = r.monitor === "top" ? outputs[0] : outputs[outputs.length - 1];
  const a = workspace.clientArea(KWin.MaximizeArea, output, workspace.currentDesktop);
  const half = Math.floor(a.width / 2);
  for (const w of windows) {
    if (w.fullScreen) {
      // Games: keep them fullscreen, just on the other monitor.
      workspace.sendClientToScreen(w, output);
      continue;
    }
    w.setMaximize(false, false);
    if (r.area === "full") {
      w.frameGeometry = { x: a.x, y: a.y, width: a.width, height: a.height };
      w.setMaximize(true, true);
    } else {
      w.frameGeometry = { x: r.area === "left" ? a.x : a.x + half, y: a.y, width: half, height: a.height };
    }
  }
  console.warn("PIR " + TAG + " placed " + r.label);
}
console.warn("PIR " + TAG + " end");
`;

/**
 * Moves windows to a monitor (whole screen or one half). Apps that were just opened may not
 * have a window yet, so it keeps trying for up to `waitSec`. After everything is placed it
 * runs once more a few seconds later, because apps often restore their own saved size right
 * after their window appears.
 */
export async function placeWindows(placements: Placement[], waitSec = 60): Promise<RunResult> {
  const script = SCRIPT.replace("__RULES__", JSON.stringify(placements));
  const result = await runOnPc(
    String.raw`
    f=$(mktemp -d); trap 'rm -rf "$f"' EXIT
    cat > "$f/template.js" <<'PIR_SCRIPT_END'
${script}
PIR_SCRIPT_END
    since=$(date +%s); deadline=$((since + ${waitSec})); pass=0; settled=0
    while :; do
      pass=$((pass + 1)); tag="pir$$x$pass"
      sed "s/__TAG__/$tag/" "$f/template.js" > "$f/$tag.js"
      qdbus org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript "$f/$tag.js" "$tag" >/dev/null
      qdbus org.kde.KWin /Scripting org.kde.kwin.Scripting.start >/dev/null
      sleep 0.5
      qdbus org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript "$tag" >/dev/null
      log=$(journalctl --user --since "@$since" -o cat | grep "PIR $tag ")
      if ! echo "$log" | grep -q " missing "; then
        [ $settled = 1 ] && break
        settled=1; sleep 3; continue
      fi
      [ $(date +%s) -ge $deadline ] && break
      sleep 2
    done
    echo "$log" | grep -v " end$" | sed "s/^PIR $tag //"`,
    (waitSec + 30) * 1000,
  );
  if (!result.ok) return { ok: false, output: `Couldn't arrange the windows: ${result.output}` };

  const lines = result.output.split("\n");
  const placed = lines.filter((l) => l.startsWith("placed ")).map((l) => l.slice(7));
  const missing = lines.filter((l) => l.startsWith("missing ")).map((l) => l.slice(8));
  const parts = [];
  if (placed.length) parts.push(`Arranged ${placed.join(", ")}.`);
  if (missing.length) parts.push(`No window found for ${missing.join(", ")}.`);
  return { ok: missing.length === 0, output: parts.join(" ") || "Nothing to arrange." };
}
