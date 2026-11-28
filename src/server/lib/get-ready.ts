import { findApp, openApps, type App } from "./apps";
import { runOnPc } from "./ssh";
import { isPcOnline } from "./status";
import { wakePc } from "./wol";
import type { RunResult } from "../../shared/types";

// "Get ready": turns the PC on if needed, then opens your apps once the desktop is up.
// Runs on the Pi, so it keeps going while the PC boots, even if the phone is closed.

/** Apps to open (see lib/apps.ts). */
const APPS = ["youtube-music", "vesktop"].map((id) => findApp(id) as App);

const CHECK_EVERY_MS = 5000;
/** Booting + automatic login normally takes about a minute; give up after 5. */
const GIVE_UP_AFTER_MS = 5 * 60 * 1000;
/** Plasma needs a few seconds after login before apps open nicely (tray, notifications). */
const SETTLE_MS = 8000;

let waiting = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** True once you're logged in on the PC's screen (the graphical session exists). */
export async function desktopReady(): Promise<boolean> {
  if (!(await isPcOnline())) return false;
  const result = await runOnPc(
    `[ -n "$(loginctl show-user "$USER" -p Display --value 2>/dev/null)" ] && systemctl --user show-environment | grep -q '^WAYLAND_DISPLAY='`,
    5000,
  );
  return result.ok;
}

async function waitThenOpen() {
  waiting = true;
  try {
    const deadline = Date.now() + GIVE_UP_AFTER_MS;
    while (Date.now() < deadline) {
      if (await desktopReady()) {
        await sleep(SETTLE_MS);
        const result = await openApps(APPS);
        console.log(`[get-ready] ${result.output}`);
        return;
      }
      await sleep(CHECK_EVERY_MS);
    }
    console.error("[get-ready] The PC didn't come up within 5 minutes; apps not opened.");
  } finally {
    waiting = false;
  }
}

export async function getReady(): Promise<RunResult> {
  if (await desktopReady()) return openApps(APPS);

  if (waiting) return { ok: true, output: "Already on it — the apps open as soon as the PC is up." };

  // Off, asleep, or still booting: wake it (harmless if it's already starting) and wait.
  if (!(await isPcOnline())) {
    const woke = await wakePc();
    if (!woke.ok) return woke;
  }
  void waitThenOpen();
  const names = APPS.map((a) => a.name).join(" and ");
  return { ok: true, output: `Turning on your PC… ${names} will open once it's up (about a minute).` };
}

/**
 * Turns the PC on if needed and waits (up to 5 minutes) until the desktop is up.
 * For callers that need the PC right now, like the assistant.
 */
export async function ensureDesktop(): Promise<RunResult> {
  if (await desktopReady()) return { ok: true, output: "The PC is on." };
  if (!(await isPcOnline())) {
    const woke = await wakePc();
    if (!woke.ok) return woke;
  }
  const deadline = Date.now() + GIVE_UP_AFTER_MS;
  while (Date.now() < deadline) {
    await sleep(CHECK_EVERY_MS);
    if (await desktopReady()) {
      await sleep(SETTLE_MS);
      return { ok: true, output: "Turned the PC on." };
    }
  }
  return { ok: false, output: "The PC didn't come up within 5 minutes." };
}
