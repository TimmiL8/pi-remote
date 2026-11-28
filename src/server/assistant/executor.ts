import { desktopReady, ensureDesktop } from "../lib/get-ready";
import { placeWindows, type Placement } from "../lib/windows";
import { findTool, type ToolResult } from "./tools";
import type { AssistantEvent, RunResult, ShortcutStep } from "../../shared/types";

// Runs tool calls, for the assistant and for custom shortcuts alike.

export interface CallOutcome {
  name: string;
  ok: boolean;
  output: string;
}

/** Remembers, across rounds of one request, that the PC is already known to be up. */
export interface RunState {
  pcReady: boolean;
}

/**
 * Runs the calls in order. Windows of apps/games opened here are arranged together at the end,
 * once they appear. Stops early (with `stopped`) if the PC can't be turned on.
 */
export async function runCalls(
  calls: ShortcutStep[],
  state: RunState,
  emit: (event: AssistantEvent) => void = () => {},
): Promise<{ outcomes: CallOutcome[]; stopped?: string }> {
  const outcomes: CallOutcome[] = [];
  const placements: Placement[] = [];

  for (const { tool: name, args } of calls) {
    emit({ type: "tool", name, args });
    const tool = findTool(name);
    let result: ToolResult;
    if (!tool) {
      result = { ok: false, output: `There's no tool called ${name}.` };
    } else {
      if (tool.needsPc && !state.pcReady && !(state.pcReady = await desktopReady())) {
        emit({ type: "status", text: "Turning the PC on and waiting for the desktop…" });
        const ready = await ensureDesktop();
        state.pcReady = ready.ok;
        if (!ready.ok) {
          emit({ type: "result", name, ok: false, output: ready.output });
          outcomes.push({ name, ok: false, output: ready.output });
          return { outcomes, stopped: ready.output };
        }
      }
      result = await tool.run(args).catch((e: Error) => ({ ok: false, output: e.message }));
    }
    console.log(`[assistant] ${name} ${JSON.stringify(args)} → ${result.ok ? "ok" : "failed"}: ${result.output.slice(0, 200)}`);
    emit({ type: "result", name, ok: result.ok, output: result.output });
    outcomes.push({ name, ok: result.ok, output: result.output });
    if (result.ok && result.placement) placements.push(result.placement);
  }

  if (placements.length) {
    emit({ type: "tool", name: "arrange_windows", args: { placements } });
    // Games take a while to show their window (launcher, anti-cheat…).
    const { ok, output } = await placeWindows(placements, placements.some((p) => p.title) ? 150 : 60);
    console.log(`[assistant] arrange_windows → ${ok ? "ok" : "failed"}: ${output}`);
    emit({ type: "result", name: "arrange_windows", ok, output });
    outcomes.push({ name: "arrange_windows", ok, output });
  }
  return { outcomes };
}

/** Runs a custom shortcut's steps; one line of output per step. */
export async function runSteps(steps: ShortcutStep[]): Promise<RunResult> {
  const { outcomes, stopped } = await runCalls(steps, { pcReady: false });
  const output = outcomes.map((o) => `${o.ok ? "✓" : "✗"} ${o.output}`).join("\n");
  return { ok: !stopped && outcomes.every((o) => o.ok), output: output || "Nothing to do." };
}
