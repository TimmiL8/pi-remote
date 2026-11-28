import { config } from "../config";

// The two models ("brains") the assistant can use, both served by Ollama:
//   pi: small (4B), always available, ~20 s per answer on the Pi's CPU.
//   pc: big (14B) on the PC's GPU, a few seconds per answer, only while the PC is on.

export type BrainId = "pi" | "pc";

export interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
  /** Base64 images, for the vision model. */
  images?: string[];
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: unknown;
}

const BRAINS = {
  pi: {
    ...config.assistant.pi,
    // Keep it in memory: loading 2.5 GB takes a while on the Pi, and it has 16 GB to spare.
    keepAlive: "24h",
    options: { temperature: 0, num_ctx: 8192 },
    think: undefined,
  },
  pc: {
    url: config.assistant.pc.url,
    model: config.assistant.pc.model,
    // Free the GPU soon after, so it doesn't hold VRAM while a game runs.
    keepAlive: "5m",
    options: { temperature: 0.2, num_ctx: 16384 },
    // Thinking first makes it noticeably better at multi-step requests; on the GPU it costs a few seconds.
    think: true,
  },
};

async function post(url: string, body: unknown, timeoutMs: number) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`The model failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export async function chat(brain: BrainId, messages: OllamaMessage[], tools: ToolSpec[], maxTokens?: number): Promise<OllamaMessage> {
  const b = BRAINS[brain];
  const json = await post(
    `${b.url}/api/chat`,
    {
      model: b.model,
      messages,
      tools: tools.map((t) => ({ type: "function", function: t })),
      stream: false,
      keep_alive: b.keepAlive,
      think: b.think,
      options: { ...b.options, ...(maxTokens ? { num_predict: maxTokens } : {}) },
    },
    // The Pi is slow, and the PC may first have to load the model into the GPU.
    5 * 60_000,
  );
  return json.message;
}

/** True if the PC's Ollama answers (the PC is on and the tunnel is up). */
export async function pcBrainAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${BRAINS.pc.url}/api/version`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Asks the PC's vision model about an image (a screenshot). */
export async function lookAt(image: Buffer, question: string): Promise<string> {
  const json = await post(
    `${BRAINS.pc.url}/api/chat`,
    {
      model: config.assistant.pc.visionModel,
      messages: [{ role: "user", content: question, images: [image.toString("base64")] }],
      stream: false,
      keep_alive: "5m",
      think: false,
      // A screenshot takes ~1800 tokens; Ollama's default context (4096) leaves too little room to answer.
      options: { temperature: 0.2, num_ctx: 16384 },
    },
    3 * 60_000,
  );
  return String(json.message?.content ?? "").trim();
}
