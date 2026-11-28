import { runOnPc } from "./ssh";
import type { ProcessState, RunResult, StopTimer } from "../../shared/types";

// Long-running processes on the PC run as systemd *user* services. That way they keep
// running after the SSH connection closes, and their output lands in the journal.

export interface UnitCommand {
  /** Program and its arguments. Each one is quoted, so user input can't inject shell code. */
  exec: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** Signal used to stop it, e.g. SIGINT so a game server saves first. */
  stopSignal?: string;
  /** How long to wait for a clean stop before killing it. */
  stopTimeoutSec?: number;
}

export interface UnitStatus {
  state: ProcessState;
  startedAt: string | null;
}

/** Wraps a string in single quotes for the shell. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function startUnit(unit: string, command: UnitCommand): Promise<RunResult> {
  const args = ["systemd-run", "--user", `--unit=${unit}`, "--quiet"];
  if (command.cwd) args.push(`--working-directory=${command.cwd}`);
  for (const [key, value] of Object.entries(command.env ?? {})) args.push(`--setenv=${key}=${value}`);
  if (command.stopSignal) args.push(`--property=KillSignal=${command.stopSignal}`);
  if (command.stopTimeoutSec) args.push(`--property=TimeoutStopSec=${command.stopTimeoutSec}`);
  args.push(...command.exec);

  // A unit that failed last time keeps its name reserved until it's reset.
  return runOnPc(`systemctl --user reset-failed ${unit} 2>/dev/null; ${args.map(shellQuote).join(" ")}`);
}

/** Returns right away; the unit keeps stopping in the background. */
export function stopUnit(unit: string): Promise<RunResult> {
  return runOnPc(`systemctl --user stop --no-block ${unit}`);
}

const STATES: Record<string, ProcessState> = {
  active: "running",
  reloading: "running",
  activating: "starting",
  deactivating: "stopping",
  failed: "failed",
};

/**
 * For quick read-only commands (they normally take ~10 ms): a short timeout and one retry
 * smooth over the rare SSH session that hangs.
 */
async function readFromPc(command: string): Promise<RunResult> {
  const first = await runOnPc(command, 5000);
  return first.ok ? first : runOnPc(command, 5000);
}

export async function getUnitStatus(unit: string): Promise<UnitStatus> {
  const result = await readFromPc(
    `systemctl --user show ${unit} --property=ActiveState --property=ActiveEnterTimestamp --value --timestamp=unix`,
  );
  const [activeState = "", enteredAt = ""] = result.output.split("\n");
  const state = STATES[activeState.trim()] ?? "stopped";
  // With --timestamp=unix the time looks like "@1792700000".
  const seconds = Number(enteredAt.trim().replace(/^@/, ""));
  return {
    state,
    startedAt: state !== "stopped" && seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
  };
}

/**
 * Last lines the unit printed, across runs. systemd's own "Started …" lines mark each run.
 * Returns null if the logs couldn't be read.
 */
export async function getUnitLogs(unit: string, lines = 300): Promise<string[] | null> {
  const result = await readFromPc(`journalctl --user --unit=${unit} --lines=${lines} --output=cat --no-pager`);
  if (!result.ok) return null;
  return result.output.split("\n").filter((line) => line && !line.startsWith("-- "));
}

/** Restarts with the same command it was started with. */
export function restartUnit(unit: string): Promise<RunResult> {
  return runOnPc(`systemctl --user restart --no-block ${unit}`);
}

// ---- Stop timer: stops a unit at a set time, e.g. a game server when you go to bed ----

const timerUnit = (unit: string) => `${unit}-autostop`;

/**
 * A systemd timer on the PC, so it fires even if the Pi restarts. `systemctl stop` waits until
 * the unit has stopped (a game server saves first), and only then is the PC shut down.
 */
export function scheduleStop(unit: string, at: Date, shutdown: boolean): Promise<RunResult> {
  const timer = timerUnit(unit);
  // e.g. "2026-10-27 23:30:00 UTC"
  const when = at.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
  const action = `systemctl --user stop ${unit}${shutdown ? "; systemctl poweroff" : ""}`;
  const args = [
    "systemd-run", "--user", `--unit=${timer}`, "--quiet",
    `--on-calendar=${when}`, "--timer-property=AccuracySec=1s",
    // getStopTimer reads the settings back from here; the formatted time systemd shows is hard to parse.
    `--description=${Math.floor(at.getTime() / 1000)} ${shutdown ? "shutdown" : "stop"}`,
    "sh", "-c", action,
  ];
  // Replaces an earlier timer.
  return runOnPc(
    `systemctl --user stop ${timer}.timer 2>/dev/null; systemctl --user reset-failed ${timer}.timer ${timer}.service 2>/dev/null; ` +
      args.map(shellQuote).join(" "),
  );
}

export async function getStopTimer(unit: string): Promise<StopTimer | null> {
  const result = await readFromPc(`systemctl --user show ${timerUnit(unit)}.timer --property=ActiveState --property=Description`);
  const props = Object.fromEntries(result.output.split("\n").map((line) => line.split(/=(.*)/s, 2)));
  const match = props.Description?.match(/^(\d+) (stop|shutdown)$/);
  if (props.ActiveState !== "active" || !match) return null;
  return { at: new Date(Number(match[1]) * 1000).toISOString(), shutdown: match[2] === "shutdown" };
}

export function cancelStopTimer(unit: string): Promise<RunResult> {
  return runOnPc(`systemctl --user stop ${timerUnit(unit)}.timer`);
}
