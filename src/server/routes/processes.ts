import { Router, type Response } from "express";
import { getValues } from "../lib/process-values";
import {
  cancelStopTimer,
  getStopTimer,
  getUnitLogs,
  getUnitStatus,
  restartUnit,
  scheduleStop,
  startUnit,
  stopUnit,
  type UnitStatus,
} from "../lib/units";
import { findProcess, processes, startProcess } from "../processes";
import type { ProcessDefinition } from "../processes/types";
import type { ProcessDetails, ProcessSummary, ProcessWizard } from "../../shared/types";

export const processRoutes = Router();

const updateUnit = (p: ProcessDefinition) => `${p.unit}-update`;

async function summarize(p: ProcessDefinition, status: UnitStatus, lines: string[] | null): Promise<ProcessSummary> {
  // The unit is up as soon as the program starts, but e.g. a game server needs a while longer.
  // If the logs couldn't be read, don't guess: keep showing it as running.
  const loading = status.state === "running" && lines !== null && p.isReady !== undefined && !p.isReady(lines);
  return {
    id: p.id,
    name: p.name,
    icon: p.icon,
    color: p.color,
    description: p.description,
    state: loading ? "starting" : status.state,
    startedAt: status.startedAt,
    installed: await p.isInstalled(),
  };
}

/** Looks up :id, or sends a 404 and returns undefined. */
function getProcess(id: string, res: Response): ProcessDefinition | undefined {
  const p = findProcess(id);
  if (!p) res.status(404).json({ ok: false, output: "Unknown process" });
  return p;
}

processRoutes.get("/", async (_req, res) => {
  const list = await Promise.all(
    processes.map(async (p) => {
      const [status, lines] = await Promise.all([getUnitStatus(p.unit), getUnitLogs(p.unit, 100)]);
      return summarize(p, status, lines);
    }),
  );
  res.json(list);
});

processRoutes.get("/:id", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;

  const [status, logs, values, update, stopTimer] = await Promise.all([
    getUnitStatus(p.unit),
    getUnitLogs(p.unit, 500),
    getValues(p.id),
    p.update ? getUnitStatus(updateUnit(p)) : null,
    getStopTimer(p.unit),
  ]);
  const lines = logs ?? [];
  const summary = await summarize(p, status, logs);
  const allValues = { ...p.defaults, ...values };
  const up = status.state !== "stopped" && status.state !== "failed";
  const details: ProcessDetails = {
    ...summary,
    info: up && p.getInfo ? p.getInfo(lines, allValues) : [],
    help: up && p.getHelp ? p.getHelp(allValues) : [],
    restart: p.restart ?? { label: "Restart", confirm: "Restart with the same settings?" },
    update: p.update && update ? { state: update.state, label: p.update.label } : null,
    stopTimer: up ? stopTimer : null,
  };
  res.json(details);
});

processRoutes.get("/:id/wizard", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;

  const wizard: ProcessWizard = {
    fields: await p.getFields(),
    values: { ...p.defaults, ...(await getValues(p.id)) },
  };
  res.json(wizard);
});

processRoutes.get("/:id/logs", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;

  const unit = req.query.source === "update" ? updateUnit(p) : p.unit;
  const lines = await getUnitLogs(unit, 400);
  if (!lines) {
    res.status(502).json({ ok: false, output: "Couldn't read the logs" });
    return;
  }
  const cleaned = p.cleanLog ? lines.map(p.cleanLog).filter((l) => l !== null) : lines;
  res.json(cleaned);
});

processRoutes.post("/:id/start", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;
  const result = await startProcess(p, req.body?.values ?? {});
  res.status(result.ok ? 200 : 400).json(result);
});

processRoutes.post("/:id/stop", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;
  // Stopped by hand: a timer left over would still shut the PC down later.
  await cancelStopTimer(p.unit);
  res.json(await stopUnit(p.unit));
});

const MAX_TIMER_MINUTES = 24 * 60;

processRoutes.post("/:id/stop-timer", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;
  const minutes = Number(req.body?.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_TIMER_MINUTES) {
    res.status(400).json({ ok: false, output: "Pick between 1 minute and 24 hours." });
    return;
  }
  if ((await getUnitStatus(p.unit)).state !== "running") {
    res.status(409).json({ ok: false, output: `${p.name} isn't running.` });
    return;
  }
  res.json(await scheduleStop(p.unit, new Date(Date.now() + minutes * 60_000), req.body?.shutdown === true));
});

processRoutes.delete("/:id/stop-timer", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;
  res.json(await cancelStopTimer(p.unit));
});

processRoutes.post("/:id/restart", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;
  res.json(await restartUnit(p.unit));
});

processRoutes.post("/:id/update", async (req, res) => {
  const p = getProcess(req.params.id, res);
  if (!p) return;
  if (!p.update) {
    res.status(400).json({ ok: false, output: "This process has no update step" });
    return;
  }
  if ((await getUnitStatus(p.unit)).state !== "stopped") {
    res.status(409).json({ ok: false, output: "Stop it before updating" });
    return;
  }
  res.json(await startUnit(updateUnit(p), p.update.command));
});
