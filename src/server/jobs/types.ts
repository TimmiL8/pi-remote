import type { InfoItem, JobProgress, ProcessField } from "../../shared/types";
import { config } from "../config";
import type { UnitCommand } from "../lib/units";

/** A kind of one-off task (download, conversion, update…) that runs on the PC until it's done. */
export interface JobDefinition {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;

  /** Starts right away when tapped, without a wizard. */
  instant?: boolean;
  /** Wizard fields. */
  getFields(): Promise<ProcessField[]>;
  defaults: Record<string, string>;
  /** Returns an error message, or null if the values are fine. */
  validate(values: Record<string, string>): string | null;
  /** Shown in the job list while it runs. */
  title(values: Record<string, string>): string;
  buildCommand(values: Record<string, string>): UnitCommand;

  /** Reads the job's output so far → progress bar. */
  progress?(lines: string[]): JobProgress | null;
  /** Reads the finished job's output → facts to show. */
  result?(lines: string[], values: Record<string, string>): InfoItem[];
  /** One-line summary of a successful run, e.g. "940 ↓ · 520 ↑ Mbps". */
  headline?(lines: string[]): string | null;
  /** Absolute path of the file the job produced, if any (offered as a download). */
  outputFile?(lines: string[]): string | null;
}

/** Wraps a bash script as a unit command; values reach the script as environment variables. */
export function bashJob(script: string, env: Record<string, string> = {}): UnitCommand {
  return { exec: ["bash", "-c", script], env, cwd: config.pc.home };
}

/** Latest line matching `pattern`, as match groups. */
export function lastMatch(lines: string[], pattern: RegExp): RegExpMatchArray | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = lines[i].match(pattern);
    if (match) return match;
  }
  return null;
}
