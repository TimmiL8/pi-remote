// Assistant tool calls in words, for the Assistant's progress and the shortcut editor.

const capitalize = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

const where = (p: Record<string, unknown>) =>
  p.monitor ? ` → ${p.monitor} monitor${p.area && p.area !== "full" ? `, ${p.area} half` : ""}` : "";

/** e.g. "Open vesktop → top monitor, right half". */
export function describeStep(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "open":
      return `Open ${args.target}${where(args)}`;
    case "arrange_windows": {
      const list = Array.isArray(args.placements) ? (args.placements as Record<string, unknown>[]) : [];
      // The assistant's own arrange step carries labels; the model's carries targets.
      const names = list.map((p) => `${p.label ?? p.target}${where(p)}`);
      return names.length ? `Show ${names.join("; ")}` : "Arrange windows";
    }
    case "close_app":
      return `Close ${args.app}`;
    case "pc_power":
      return `${capitalize(String(args.action))} the PC`;
    case "media":
      return `Media: ${args.action}`;
    case "set_volume":
      return `Volume ${args.percent}%`;
    case "run_shortcut":
      return `Run shortcut "${args.name}"`;
    case "create_shortcut":
      return `Create shortcut ${args.icon ?? ""} "${args.label}"`;
    case "delete_shortcut":
      return `Delete shortcut "${args.name}"`;
    case "look_at_screen":
      return "Look at the screen";
    case "start_valheim_server": {
      // Never show the password.
      const shown = Object.entries(args).filter(([k]) => k !== "password").map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`);
      return `Start Valheim server${shown.length ? ` (${shown.join(", ")})` : ""}`;
    }
    default:
      return capitalize(name.replace(/_/g, " "));
  }
}
