import { runOnPc } from "../lib/ssh";
import { bashJob, lastMatch, type JobDefinition } from "./types";
import type { InfoItem } from "../../shared/types";

/**
 * Updating needs root. The PC allows exactly these commands without a password, via
 * /etc/sudoers.d/pi-remote (set up once by hand — see SETUP_COMMAND).
 */
export const SUDOERS_RULE =
  "tima ALL=(root) NOPASSWD: /usr/bin/nobara-sync cli, /usr/bin/nobara-sync cli --all, " +
  "/usr/bin/flatpak update -y --noninteractive, /usr/bin/systemctl reboot";

export const SETUP_COMMAND =
  `echo '${SUDOERS_RULE}' | sudo tee /etc/sudoers.d/pi-remote >/dev/null && ` +
  "sudo chmod 440 /etc/sudoers.d/pi-remote && sudo visudo -c";

// $WHAT is "all", "system" or "flatpak". Prints NEEDS_SETUP if the sudo rule is missing,
// and REBOOT_NEEDED if a newer kernel was installed than the one running.
const SCRIPT = String.raw`
set -uo pipefail
case "$WHAT" in
  all)     set -- /usr/bin/nobara-sync cli --all ;;
  system)  set -- /usr/bin/nobara-sync cli ;;
  flatpak) set -- /usr/bin/flatpak update -y --noninteractive ;;
esac
if ! sudo -n -l "$@" >/dev/null 2>&1; then
  echo "NEEDS_SETUP"
  exit 2
fi
echo "Running: $*"
sudo -n "$@" 2>&1
status=$?
newest=$(rpm -q --last kernel-core | head -1 | awk '{print $1}' | sed 's/^kernel-core-//')
[ "$newest" != "$(uname -r)" ] && echo "REBOOT_NEEDED"
echo "EXIT $status"
exit $status
`;

/** Counts pending updates (cached package data, so it's quick). */
async function countUpdates(): Promise<{ system: number | null; flatpak: number | null }> {
  const result = await runOnPc(
    "echo SYSTEM $(dnf check-upgrade -q 2>/dev/null | grep -cE '^[^[:space:]]+\\.(x86_64|i686|noarch)[[:space:]]'); " +
      "echo FLATPAK $(flatpak remote-ls --updates --columns=application 2>/dev/null | wc -l)",
  );
  const read = (name: string) => {
    const n = result.output.match(new RegExp(`${name} (\\d+)`))?.[1];
    return n === undefined ? null : Number(n);
  };
  return { system: read("SYSTEM"), flatpak: read("FLATPAK") };
}

const plural = (n: number | null, word: string) => (n === null ? `? ${word}s` : `${n} ${word}${n === 1 ? "" : "s"}`);

export const update: JobDefinition = {
  id: "update",
  name: "System update",
  icon: "🛠️",
  color: "#30a46c",
  description: "Nobara packages and Flatpak apps",

  async getFields() {
    const { system, flatpak } = await countUpdates();
    const big = (system ?? 0) > 500;
    return [
      {
        key: "what",
        label: "What to update",
        step: "Update",
        type: "choice",
        options: [
          { value: "all", label: "Everything", description: `${plural(system, "package")} + ${plural(flatpak, "app")}` },
          { value: "system", label: "System only", description: plural(system, "package") },
          { value: "flatpak", label: "Apps only", description: `${plural(flatpak, "Flatpak app")}` },
        ],
        help: big
          ? "⚠️ This is a big update — it looks like a new Nobara version. It can take a long time and needs a restart. Best done when you're at the PC."
          : "Uses Nobara's own updater, the same as the Update System app.",
      },
    ];
  },

  defaults: { what: "all" },

  validate(v) {
    return ["all", "system", "flatpak"].includes(v.what) ? null : "Pick what to update.";
  },

  title(v) {
    return { all: "Update everything", system: "Update system", flatpak: "Update apps" }[v.what] ?? "Update";
  },

  buildCommand(v) {
    return bashJob(SCRIPT, { WHAT: v.what });
  },

  progress(lines) {
    // dnf-style "[ 12/240]" counters, when the updater prints them.
    const counter = lastMatch(lines, /\[\s*(\d+)\/(\d+)\]/);
    const last = lines.filter((l) => l.trim()).at(-1)?.trim().slice(0, 80) ?? "Starting…";
    return {
      percent: counter ? (Number(counter[1]) / Number(counter[2])) * 100 : null,
      text: last,
    };
  },

  headline(lines) {
    return lines.includes("REBOOT_NEEDED") ? "Updated · restart needed" : "Up to date";
  },

  result(lines) {
    if (lines.includes("NEEDS_SETUP")) {
      return [
        { label: "One-time setup needed", value: "Run this in Konsole on the PC, then try again:" },
        { label: "Command", value: SETUP_COMMAND, copy: true },
      ];
    }
    const exit = lastMatch(lines, /^EXIT (\d+)/)?.[1];
    const items: InfoItem[] = [{ label: "Result", value: exit === "0" ? "Updated" : `Failed (exit ${exit ?? "?"})` }];
    if (lines.includes("REBOOT_NEEDED")) {
      items.push({ label: "Restart needed", value: "Yes — use Restart PC in Shortcuts" });
    }
    return items;
  },
};
