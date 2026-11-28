import { chat, pcBrainAvailable, type BrainId, type OllamaMessage, type ToolSpec } from "./brains";
import { runCalls, type RunState } from "./executor";
import { checkSteps, TOOLS } from "./tools";
import type { AssistantEvent, BrainChoice, ChatMessage, ShortcutStep } from "../../shared/types";

// The assistant turns a request like "open rocket league on the bottom monitor and music +
// discord split on the top one" into tool calls. Questions, analysis and making shortcuts need
// the big model on the PC's GPU, which only runs while the PC is on; the small model on the Pi
// covers plain commands when it's off.

const BASE_PROMPT = `You control the user's PC from their Raspberry Pi by calling tools.
- Do every part of the request. You can call several tools at once.
- To put an app or game on a monitor, give monitor and area when you call open. The monitors are "top" and "bottom" (higher = top, lower = bottom). "Split screen" on a monitor means one window on the left half and one on the right.
- Discord is the app "vesktop". Music is "youtube-music". Any other installed app can be opened by its name.
- Only do what the latest message asks; earlier messages are just context. Never invent passwords or world names: leave out what you weren't given (the last used value is kept).
- Reply in the user's language. Never say a tool did something unless its result says so; if something failed, say what.`;

const PI_PROMPT = `${BASE_PROMPT}
- If the request needs something your tools can't do (questions about the PC like temperatures, what's running, disk space, what's on the screen, devices on the Wi-Fi; making, changing or deleting shortcuts; anything that needs analysis or planning), call use_pc_brain and nothing else.
- A short general-knowledge question: just answer it in one or two sentences, no tools.
- After the tools ran, reply with one short sentence about what happened.`;

const PC_PROMPT = `${BASE_PROMPT}
- For questions about the PC, call the information tools, then answer with what matters (a conclusion or advice), not a dump of the numbers.
- To make a shortcut, call create_shortcut. Its steps run later without you, so every step needs complete arguments. To change one, delete it and create it again.
- General questions: answer from your own knowledge, briefly.
- Keep replies short: a few sentences at most, for a phone screen. Plain text: no Markdown (no **, #, or tables); simple "- " lists are fine.`;

/** The Pi model's way out: the request needs the PC's model, so the user is told how to get it. */
const HANDOFF: ToolSpec = {
  name: "use_pc_brain",
  description:
    "Use this instead of other tools for: questions about the PC (why it's slow, temperatures, CPU/RAM/disk, what's running, " +
    "what's on screen, Wi-Fi devices), making/changing/deleting shortcuts, analysis, advice or planning.",
  parameters: { type: "object", properties: {} },
};

const spec = (t: (typeof TOOLS)[number]): ToolSpec => ({ name: t.name, description: t.description, parameters: t.parameters });
const PI_TOOLS = TOOLS.filter((t) => !t.pcBrainOnly).map(spec);
const PC_TOOLS = TOOLS.map(spec);

/** The small model does better, and the Pi answers faster, with little context. */
const HISTORY = { pi: 2, pc: 8 };
const MAX_ROUNDS = 6;

const PC_OFF = "That needs the PC's AI, which only runs while the PC is on. Turn the PC on and ask again.";
const PI_ONLY = "That needs the PC's AI. Switch to Auto or PC at the top and ask again.";

let busy = false;

/** One brain working on the request until it replies. Returns "handoff" if the Pi model says it needs the PC's. */
async function converse(
  brain: BrainId,
  history: ChatMessage[],
  state: RunState,
  emit: (event: AssistantEvent) => void,
): Promise<"done" | "handoff"> {
  const messages: OllamaMessage[] = [
    { role: "system", content: brain === "pi" ? PI_PROMPT : PC_PROMPT },
    ...history.slice(-HISTORY[brain]).map((m) => ({ role: m.role, content: m.content })),
  ];
  const tools = brain === "pi" ? [...PI_TOOLS, HANDOFF] : PC_TOOLS;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    emit({ type: "thinking", brain });
    const reply = await chat(brain, messages, tools);
    messages.push(reply);

    const calls = reply.tool_calls ?? [];
    if (calls.some((c) => c.function.name === HANDOFF.name)) return "handoff";
    if (!calls.length) {
      emit({ type: "reply", text: reply.content.trim() || "Done." });
      return "done";
    }

    const steps: ShortcutStep[] = calls.map((c) => ({ tool: c.function.name, args: c.function.arguments ?? {} }));
    const { outcomes, stopped } = await runCalls(steps, state, emit);
    if (stopped) {
      emit({ type: "reply", text: stopped });
      return "done";
    }
    for (const o of outcomes) messages.push({ role: "tool", tool_name: o.name, content: `${o.ok ? "OK" : "FAILED"}: ${o.output}` });
  }
  emit({ type: "reply", text: "That took too many steps, so I stopped. Check the results above." });
  return "done";
}

/**
 * Runs one request. `emit` reports progress as it happens (thinking, each tool, the reply),
 * since on the Pi's CPU a request takes a while.
 */
export async function runAssistant(history: ChatMessage[], choice: BrainChoice, emit: (event: AssistantEvent) => void): Promise<void> {
  if (busy) {
    emit({ type: "error", text: "I'm still working on the previous request." });
    return;
  }
  busy = true;
  try {
    const state: RunState = { pcReady: false };
    // Auto: the PC's model whenever the PC is on (it's both smarter and faster). With the PC off,
    // the Pi's model does the plain commands and says so when something needs the PC.
    const pcOn = choice !== "pi" && (await pcBrainAvailable());
    if (choice === "pc" && !pcOn) {
      emit({ type: "reply", text: PC_OFF });
      return;
    }
    if (pcOn) {
      await converse("pc", history, state, emit);
      return;
    }
    if ((await converse("pi", history, state, emit)) === "handoff") {
      // In Pi mode the PC may well be on; the user just picked the Pi.
      emit({ type: "reply", text: choice === "pi" && (await pcBrainAvailable()) ? PI_ONLY : PC_OFF });
    }
  } catch (error) {
    emit({ type: "error", text: (error as Error).message });
  } finally {
    busy = false;
  }
}

const PLAN_PROMPT = `You build shortcuts: buttons that run a fixed list of tool calls in order, with no AI involved.
Turn the user's description into those tool calls and make them all now, in one reply. They won't run now; they're saved.
- Give every argument the steps need. The monitors are "top" and "bottom". Discord is "vesktop", music is "youtube-music".
- Don't ask questions and don't explain: just call the tools.`;

/**
 * Turns a description ("open steam and set volume to 40") into shortcut steps, using the PC's
 * model when it's on and the Pi's otherwise. Nothing is run.
 */
export async function planShortcut(description: string): Promise<{ steps: ShortcutStep[]; brain: BrainId } | { error: string }> {
  const brain: BrainId = (await pcBrainAvailable()) ? "pc" : "pi";
  const allowed = TOOLS.filter((t) => !t.notInShortcuts && (brain === "pc" || !t.pcBrainOnly)).map(spec);
  const reply = await chat(brain, [{ role: "system", content: PLAN_PROMPT }, { role: "user", content: description }], allowed);
  const calls = reply.tool_calls ?? [];
  if (!calls.length) return { error: reply.content.trim() || "Couldn't turn that into steps. Try describing the actions more plainly." };
  const steps = checkSteps(calls.map((c) => ({ tool: c.function.name, args: c.function.arguments })));
  return typeof steps === "string" ? { error: steps } : { steps, brain };
}

/**
 * Loads the Pi model and reads the instructions and tool list once in the background, so the first
 * request after a restart doesn't wait a minute for that. Ollama keeps the result cached.
 */
export function warmUp() {
  chat("pi", [{ role: "system", content: PI_PROMPT }, { role: "user", content: "hi" }], [...PI_TOOLS, HANDOFF], 1).catch(() =>
    console.error("[assistant] Ollama isn't reachable; the Assistant tab won't work."),
  );
}
