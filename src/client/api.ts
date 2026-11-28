import type {
  AssistantEvent,
  BrainChoice,
  ChatMessage,
  CustomShortcut,
  FolderListing,
  GamesOverview,
  HardwareSnapshot,
  JobDetails,
  JobsOverview,
  LogSource,
  MediaAction,
  MediaState,
  NetworkDevice,
  ProcessDetails,
  ProcessSummary,
  ProcessWizard,
  RunResult,
  ShortcutInfo,
  ShortcutStep,
  StatusInfo,
} from "../shared/types";

/** Thrown when the session has expired, so the app can show the login screen. */
export class LoggedOutError extends Error {}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (res.status === 401 && url !== "/api/login") throw new LoggedOutError();
  // Failed reads throw, so callers keep what they showed before. (Actions return a RunResult either way.)
  if (!res.ok && (init?.method ?? "GET") === "GET") throw new Error(`${url} failed (${res.status})`);
  return res.json();
}

const post = (url: string, body?: unknown) =>
  request<RunResult>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

export const getSession = () => request<{ loggedIn: boolean }>("/api/session");
export const login = (password: string) => post("/api/login", { password });
export const logout = () => post("/api/logout");

export const getStatus = () => request<StatusInfo>("/api/status");
export const getShortcuts = () => request<(ShortcutInfo | CustomShortcut)[]>("/api/shortcuts");
export const runShortcut = (id: string) => post(`/api/shortcuts/${encodeURIComponent(id)}/run`);

/** Turns a description into steps (nothing runs). */
export const planShortcut = (description: string) =>
  request<{ steps: ShortcutStep[]; brain: "pi" | "pc" } | { error: string }>("/api/shortcuts/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ description }),
  });

/** Creates a shortcut, or updates the one with `id`. On success, `output` is its id. */
export const saveShortcut = (shortcut: Omit<CustomShortcut, "id" | "custom">, id?: string) =>
  request<RunResult>(id ? `/api/shortcuts/custom/${encodeURIComponent(id)}` : "/api/shortcuts/custom", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(shortcut),
  });

export const deleteShortcut = (id: string) =>
  request<RunResult>(`/api/shortcuts/custom/${encodeURIComponent(id)}`, { method: "DELETE" });

export const getMedia = () => request<MediaState>("/api/media");
export const mediaAction = (action: MediaAction) => post(`/api/media/${action}`);
export const setVolume = (percent: number) => post("/api/media/volume", { percent });

/** Returns a blob: URL for the screenshot image, ready for an <img>. */
export async function takeScreenshot(): Promise<string> {
  const res = await fetch("/api/screenshot");
  if (res.status === 401) throw new LoggedOutError();
  if (!res.ok) throw new Error((await res.json()).output);
  return URL.createObjectURL(await res.blob());
}

const processUrl = (id: string) => `/api/processes/${encodeURIComponent(id)}`;

export const getProcesses = () => request<ProcessSummary[]>("/api/processes");
export const getProcess = (id: string) => request<ProcessDetails>(processUrl(id));
export const getWizard = (id: string) => request<ProcessWizard>(`${processUrl(id)}/wizard`);
export const getProcessLogs = (id: string, source: LogSource) =>
  request<string[]>(`${processUrl(id)}/logs?source=${source}`);
export const startProcess = (id: string, values: Record<string, string>) => post(`${processUrl(id)}/start`, { values });
export const stopProcess = (id: string) => post(`${processUrl(id)}/stop`);
export const restartProcess = (id: string) => post(`${processUrl(id)}/restart`);
export const updateProcess = (id: string) => post(`${processUrl(id)}/update`);
export const setStopTimer = (id: string, minutes: number, shutdown: boolean) =>
  post(`${processUrl(id)}/stop-timer`, { minutes, shutdown });
export const cancelStopTimer = (id: string) => request<RunResult>(`${processUrl(id)}/stop-timer`, { method: "DELETE" });

// ---- Jobs ----

const jobUrl = (id: string) => `/api/jobs/${encodeURIComponent(id)}`;

export const getJobs = () => request<JobsOverview>("/api/jobs");
export const getJobWizard = (type: string) => request<ProcessWizard>(`/api/jobs/types/${encodeURIComponent(type)}/wizard`);
/** On success, `output` is the new job's id. */
export const startJob = (type: string, values: Record<string, string>) =>
  post(`/api/jobs/types/${encodeURIComponent(type)}/start`, { values });
export const getJob = (id: string) => request<JobDetails>(jobUrl(id));
export const getJobLogs = (id: string) => request<string[]>(`${jobUrl(id)}/logs`);
export const cancelJob = (id: string) => post(`${jobUrl(id)}/cancel`);
export const deleteJob = (id: string) => request<RunResult>(jobUrl(id), { method: "DELETE" });

// ---- Files on the PC ----

export const listFiles = (path: string) => request<FolderListing>(`/api/files?path=${encodeURIComponent(path)}`);
export const downloadUrl = (path: string) => `/api/files/download?path=${encodeURIComponent(path)}`;

/** Uploads a file into a folder on the PC. Resolves to the saved path (relative to home). */
export function uploadFile(file: File, dir: string, onProgress: (fraction: number) => void): Promise<string> {
  // XMLHttpRequest, because fetch can't report upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/files/upload?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status === 401) return reject(new LoggedOutError());
      const result = JSON.parse(xhr.responseText) as RunResult;
      if (result.ok) resolve(result.output);
      else reject(new Error(result.output));
    };
    xhr.onerror = () => reject(new Error("Upload failed — check the connection"));
    xhr.send(file);
  });
}

// ---- Games, hardware, network ----

export const getGames = () => request<GamesOverview>("/api/games");
export const launchGame = (id: string) => post(`/api/games/${encodeURIComponent(id)}/launch`);
export const quitGame = () => post("/api/games/quit");

export const getHardware = () => request<HardwareSnapshot>("/api/hardware");

export const scanNetwork = () => request<NetworkDevice[]>("/api/network");
export const setDeviceLabel = (mac: string, label: string) =>
  request<RunResult>(`/api/network/${encodeURIComponent(mac)}/label`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });

// ---- Assistant ----

/** Sends the conversation; calls `onEvent` for each step as the Pi reports it. Resolves when it's done. */
export async function askAssistant(
  messages: ChatMessage[],
  brain: BrainChoice,
  onEvent: (event: AssistantEvent) => void,
): Promise<void> {
  const res = await fetch("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, brain }),
  });
  if (res.status === 401) throw new LoggedOutError();
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.output ?? `Assistant failed (${res.status})`);

  // One JSON event per line; a chunk can end mid-line, so keep the rest for the next one.
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line));
  }
}
