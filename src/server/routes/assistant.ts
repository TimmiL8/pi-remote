import { Router } from "express";
import { runAssistant } from "../assistant/agent";
import type { BrainChoice, ChatMessage } from "../../shared/types";

export const assistantRoutes = Router();

/** Streams progress as newline-separated JSON (AssistantEvent), so the phone shows each step live. */
assistantRoutes.post("/", async (req, res) => {
  const history: ChatMessage[] = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter((m: ChatMessage) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
    .map((m: ChatMessage) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  if (history.at(-1)?.role !== "user") {
    res.status(400).json({ ok: false, output: "Send a message" });
    return;
  }

  const brain: BrainChoice = ["pi", "pc"].includes(req.body?.brain) ? req.body.brain : "auto";

  res.set({ "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
  // The actions keep running if the phone disconnects; only the progress updates are lost.
  await runAssistant(history, brain, (event) => {
    if (!res.writableEnded) res.write(JSON.stringify(event) + "\n");
  });
  res.end();
});
