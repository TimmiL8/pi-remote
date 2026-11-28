import { Router, type Response } from "express";
import { toHomeRelative } from "../lib/files";
import { addJob, loadJobs, removeJob, updateJob, type StoredJob } from "../lib/jobs-store";
import { runOnPc } from "../lib/ssh";
import { getUnitLogs, getUnitStatus, startUnit, stopUnit } from "../lib/units";
import { findJobType, jobTypes } from "../jobs";
import type { JobDefinition } from "../jobs/types";
import type { JobDetails, JobsOverview, JobSummary, ProcessWizard } from "../../shared/types";

export const jobRoutes = Router();

const unitName = (jobId: string) => `pi-remote-job-${jobId}`;

/**
 * Checks a running job with systemd. When it has ended, works out the result from its
 * logs once and stores it, so finished jobs never need the PC again.
 */
async function refresh(job: StoredJob): Promise<string[] | null> {
  if (job.state !== "running") return null;
  const def = findJobType(job.type);
  const unit = unitName(job.id);
  const [status, lines] = await Promise.all([getUnitStatus(unit), getUnitLogs(unit, 300)]);
  if (status.state === "running" || status.state === "starting" || status.state === "stopping") return lines;
  if (!lines) return null; // Couldn't read; try again next time.

  // A transient unit that exited cleanly disappears ("stopped"); a failed one stays "failed".
  const failed = status.state === "failed";
  const output = !failed && def?.outputFile ? def.outputFile(lines) : null;
  await updateJob(job.id, {
    state: failed ? "failed" : "done",
    finishedAt: new Date().toISOString(),
    result: def?.result ? def.result(lines, job.values) : [],
    headline: !failed && def?.headline ? def.headline(lines) : null,
    outputFile: output ? toHomeRelative(output) : null,
  });
  if (failed) await runOnPc(`systemctl --user reset-failed ${unit}`);
  return lines;
}

function summarize(job: StoredJob, lines: string[] | null): JobSummary {
  const def = findJobType(job.type);
  return {
    id: job.id,
    type: job.type,
    title: job.title,
    icon: def?.icon ?? "⚙️",
    color: def?.color ?? "#888888",
    state: job.state,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    progress: job.state === "running" && lines && def?.progress ? def.progress(lines) : null,
    headline: job.headline,
  };
}

function getType(id: string, res: Response): JobDefinition | undefined {
  const def = findJobType(id);
  if (!def) res.status(404).json({ ok: false, output: "Unknown task" });
  return def;
}

jobRoutes.get("/", async (_req, res) => {
  const jobs = await loadJobs();
  const summaries = await Promise.all(jobs.map(async (job) => summarize(job, await refresh(job))));
  const overview: JobsOverview = {
    types: jobTypes.map((t) => ({
      id: t.id,
      name: t.name,
      icon: t.icon,
      color: t.color,
      description: t.description,
      instant: t.instant ?? false,
      lastHeadline: jobs.find((j) => j.type === t.id && j.headline)?.headline ?? null,
    })),
    jobs: summaries,
  };
  res.json(overview);
});

jobRoutes.get("/types/:type/wizard", async (req, res) => {
  const def = getType(req.params.type, res);
  if (!def) return;
  const wizard: ProcessWizard = { fields: await def.getFields(), values: { ...def.defaults } };
  res.json(wizard);
});

jobRoutes.post("/types/:type/start", async (req, res) => {
  const def = getType(req.params.type, res);
  if (!def) return;

  const values: Record<string, string> = {};
  for (const key of Object.keys(def.defaults)) values[key] = String(req.body?.values?.[key] ?? def.defaults[key]);
  const error = def.validate(values);
  if (error) {
    res.status(400).json({ ok: false, output: error });
    return;
  }

  const id = `${def.id}-${Date.now().toString(36)}`;
  const result = await startUnit(unitName(id), def.buildCommand(values));
  if (!result.ok) {
    res.status(500).json(result);
    return;
  }
  await addJob({
    id,
    type: def.id,
    title: def.title(values),
    values,
    createdAt: new Date().toISOString(),
    state: "running",
    finishedAt: null,
    result: [],
    headline: null,
    outputFile: null,
  });
  res.json({ ok: true, output: id });
});

jobRoutes.get("/:id", async (req, res) => {
  const job = (await loadJobs()).find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ ok: false, output: "Unknown job" });
    return;
  }
  const lines = await refresh(job);
  const details: JobDetails = { ...summarize(job, lines), result: job.result, outputFile: job.outputFile };
  res.json(details);
});

jobRoutes.get("/:id/logs", async (req, res) => {
  const lines = await getUnitLogs(unitName(req.params.id), 400);
  if (!lines) {
    res.status(502).json({ ok: false, output: "Couldn't read the logs" });
    return;
  }
  res.json(lines);
});

jobRoutes.post("/:id/cancel", async (req, res) => {
  const job = (await loadJobs()).find((j) => j.id === req.params.id);
  if (!job || job.state !== "running") {
    res.status(400).json({ ok: false, output: "It isn't running" });
    return;
  }
  await updateJob(job.id, { state: "cancelled", finishedAt: new Date().toISOString() });
  res.json(await stopUnit(unitName(job.id)));
});

jobRoutes.delete("/:id", async (req, res) => {
  await removeJob(req.params.id);
  res.json({ ok: true, output: "Removed" });
});
