import type { InfoItem, ProcessField } from "../../shared/types";
import type { UnitCommand } from "../lib/units";

/** Everything the app needs to know to run one kind of process on the PC. */
export interface ProcessDefinition {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  /** systemd user unit name on the PC. */
  unit: string;

  /** Wizard fields. Async so options can be loaded from the PC (e.g. world list). */
  getFields(): Promise<ProcessField[]>;
  defaults: Record<string, string>;
  /** Returns an error message, or null if the values are fine. */
  validate(values: Record<string, string>): string | null;
  /** Optional work before starting, e.g. copying files. Can return changed values, or an error. */
  prepare?(values: Record<string, string>): Promise<{ error?: string; values: Record<string, string> }>;
  buildCommand(values: Record<string, string>): UnitCommand;

  /** Lines from the current run → facts to show while it runs. */
  getInfo?(lines: string[], values: Record<string, string>): InfoItem[];
  /** Custom wording for the Restart button, e.g. when restarting also saves. */
  restart?: { label: string; confirm: string };
  /** Tips shown under the info while it runs, e.g. how to connect. */
  getHelp?(values: Record<string, string>): string[];
  /** While the unit is up but this returns false, the app shows "Starting". */
  isReady?(lines: string[]): boolean;
  /** Tidies a log line for display: return null to hide it, or a changed line (e.g. masked secrets). */
  cleanLog?(line: string): string | null;

  isInstalled(): Promise<boolean>;
  /** Optional install/update step, run as its own unit with its own logs. */
  update?: { label: string; command: UnitCommand };
}
