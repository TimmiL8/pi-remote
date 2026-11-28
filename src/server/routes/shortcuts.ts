import { Router } from "express";
import { planShortcut } from "../assistant/agent";
import { runSteps } from "../assistant/executor";
import { checkSteps } from "../assistant/tools";
import { deleteCustomShortcut, getCustomShortcut, listCustomShortcuts, saveCustomShortcut } from "../lib/custom-shortcuts";
import { shortcuts } from "../shortcuts";
import type { ShortcutInfo } from "../../shared/types";

export const shortcutRoutes = Router();

/** Built-in shortcuts first, then the ones made on the site (with their steps, for editing). */
shortcutRoutes.get("/", async (_req, res) => {
  const builtIn: ShortcutInfo[] = shortcuts.map(({ id, label, icon, confirm }) => ({ id, label, icon, confirm }));
  res.json([...builtIn, ...(await listCustomShortcuts())]);
});

shortcutRoutes.post("/:id/run", async (req, res) => {
  const builtIn = shortcuts.find((s) => s.id === req.params.id);
  const custom = builtIn ? undefined : await getCustomShortcut(req.params.id);
  if (!builtIn && !custom) {
    res.status(404).json({ ok: false, output: "Unknown shortcut" });
    return;
  }

  const result = builtIn ? await builtIn.run() : await runSteps(custom!.steps);
  console.log(`[${req.params.id}] ${result.ok ? "ok" : "failed"}: ${result.output}`);
  res.json(result);
});

// ---- Making your own ----

/** Turns a description into steps with the assistant's model, without running them. */
shortcutRoutes.post("/plan", async (req, res) => {
  const description = String(req.body?.description ?? "").trim();
  if (!description) {
    res.status(400).json({ error: "Describe what the shortcut should do." });
    return;
  }
  try {
    const plan = await planShortcut(description.slice(0, 500));
    res.status("error" in plan ? 400 : 200).json(plan);
  } catch (error) {
    res.status(502).json({ error: `The assistant isn't reachable: ${(error as Error).message}` });
  }
});

/** Creates (no id) or replaces (with id) a custom shortcut. */
shortcutRoutes.put(["/custom", "/custom/:id"], async (req, res) => {
  const id = typeof req.params.id === "string" ? req.params.id : undefined;
  const label = String(req.body?.label ?? "").trim();
  const steps = checkSteps(Array.isArray(req.body?.steps) ? req.body.steps : []);
  if (!label) {
    res.status(400).json({ ok: false, output: "Give the shortcut a name." });
    return;
  }
  if (typeof steps === "string") {
    res.status(400).json({ ok: false, output: steps });
    return;
  }
  if (id && !(await getCustomShortcut(id))) {
    res.status(404).json({ ok: false, output: "Unknown shortcut" });
    return;
  }
  const saved = await saveCustomShortcut(
    { label, icon: String(req.body?.icon ?? ""), description: String(req.body?.description ?? ""), steps, confirm: req.body?.confirm === true },
    id,
  );
  res.json({ ok: true, output: saved.id });
});

shortcutRoutes.delete("/custom/:id", async (req, res) => {
  const deleted = await deleteCustomShortcut(req.params.id);
  res.status(deleted ? 200 : 404).json({ ok: deleted, output: deleted ? "Deleted" : "Unknown shortcut" });
});
