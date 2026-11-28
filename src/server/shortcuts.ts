import type { RunResult, ShortcutInfo } from "../shared/types";
import { getReady } from "./lib/get-ready";
import { runOnPc } from "./lib/ssh";
import { wakePc } from "./lib/wol";

export interface Shortcut extends ShortcutInfo {
  /** What the button does on the server. */
  run: () => Promise<RunResult>;
}

/** Runs a shell command on the PC over SSH. */
const ssh = (command: string) => () => runOnPc(command);

// Add your own buttons here. Only these actions can ever be run:
// the phone sends a shortcut id, never a command.
export const shortcuts: Shortcut[] = [
  {
    id: "get-ready",
    label: "Get ready",
    icon: "☀️",
    // Turns the PC on if needed, then opens YouTube Music and Vesktop (see lib/get-ready.ts).
    run: getReady,
  },
  {
    id: "wake",
    label: "Turn on PC",
    icon: "⚡",
    run: wakePc,
  },
  {
    id: "status",
    label: "PC status",
    icon: "📊",
    run: ssh("uptime -p && free -h | awk '/^Mem/ {print \"RAM: \" $3 \" / \" $2}'"),
  },
  {
    id: "lock",
    label: "Lock screen",
    icon: "🔒",
    // Locks only your desktop session; locking all sessions needs admin rights.
    run: ssh("loginctl lock-session \"$(loginctl show-user \"$USER\" -p Display --value)\" && echo Locked"),
  },
  {
    id: "restart",
    label: "Restart PC",
    icon: "🔁",
    // Allowed without a password by /etc/sudoers.d/pi-remote (see jobs/update.ts).
    run: ssh("sudo -n /usr/bin/systemctl reboot"),
    confirm: true,
  },
  {
    id: "sleep",
    label: "Sleep",
    icon: "😴",
    run: ssh("systemctl suspend"),
    confirm: true,
  },
];
