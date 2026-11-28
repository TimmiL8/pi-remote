import { getValues, saveValues } from "../lib/process-values";
import { startUnit } from "../lib/units";
import { valheim } from "./valheim";
import type { ProcessDefinition } from "./types";
import type { RunResult } from "../../shared/types";

// Every process the Processes tab can run. Add new ones here.
export const processes: ProcessDefinition[] = [valheim];

export function findProcess(id: string): ProcessDefinition | undefined {
  return processes.find((p) => p.id === id);
}

/**
 * Validates, prepares and starts a process. Missing fields fall back to the last used values,
 * then the defaults. Used by the Start button and by the assistant.
 */
export async function startProcess(p: ProcessDefinition, input: Record<string, unknown>): Promise<RunResult> {
  const previous = { ...p.defaults, ...(await getValues(p.id)) };
  // Only keep the fields this process knows about, as strings.
  const values: Record<string, string> = {};
  for (const key of Object.keys(p.defaults)) values[key] = String(input[key] ?? previous[key]);

  const error = p.validate(values);
  if (error) return { ok: false, output: error };

  const prepared = p.prepare ? await p.prepare(values) : { values };
  if (prepared.error) return { ok: false, output: prepared.error };

  await saveValues(p.id, prepared.values);
  return startUnit(p.unit, p.buildCommand(prepared.values));
}
