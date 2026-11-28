import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { InfoItem, JobState } from "../../shared/types";

// Job history, kept on the Pi. A job's live state comes from systemd while it runs;
// once it ends, its result is worked out once and stored here.

export interface StoredJob {
  id: string;
  type: string;
  title: string;
  values: Record<string, string>;
  createdAt: string;
  state: JobState;
  finishedAt: string | null;
  result: InfoItem[];
  headline: string | null;
  outputFile: string | null;
}

const FILE = path.join(os.homedir(), ".config", "pi-remote", "jobs.json");
const MAX_JOBS = 40;

let cache: StoredJob[] | null = null;

export async function loadJobs(): Promise<StoredJob[]> {
  if (!cache) {
    try {
      cache = JSON.parse(await fs.readFile(FILE, "utf8"));
    } catch {
      cache = [];
    }
  }
  return cache!;
}

async function persist() {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(cache, null, 2), { mode: 0o600 });
}

export async function addJob(job: StoredJob) {
  const jobs = await loadJobs();
  jobs.unshift(job);
  // Drop the oldest finished jobs beyond the limit.
  while (jobs.length > MAX_JOBS) {
    const index = jobs.findLastIndex((j) => j.state !== "running");
    if (index === -1) break;
    jobs.splice(index, 1);
  }
  await persist();
}

export async function updateJob(id: string, changes: Partial<StoredJob>) {
  const jobs = await loadJobs();
  const job = jobs.find((j) => j.id === id);
  if (job) Object.assign(job, changes);
  await persist();
}

export async function removeJob(id: string) {
  const jobs = await loadJobs();
  cache = jobs.filter((j) => j.id !== id);
  await persist();
}
