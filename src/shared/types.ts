// Types shared by the frontend and the backend.

/** What the frontend sees. The actual action stays on the server. */
export interface ShortcutInfo {
  id: string;
  label: string;
  icon: string;
  /** Ask "Are you sure?" before running. */
  confirm?: boolean;
  /** Made on the site; can be edited and deleted. */
  custom?: boolean;
}

/** One action of a custom shortcut: an assistant tool and its arguments. */
export interface ShortcutStep {
  tool: string;
  args: Record<string, unknown>;
}

export interface CustomShortcut extends ShortcutInfo {
  /** What it should do, in the user's words; used to rebuild the steps. */
  description: string;
  steps: ShortcutStep[];
}

export interface RunResult {
  ok: boolean;
  output: string;
}

export interface StatusInfo {
  pc: { online: boolean };
  pi: {
    tempC: number | null;
    load: number;
    memUsedPercent: number;
    uptimeSeconds: number;
  };
}

/** Messages the browser sends over the terminal WebSocket. */
export type TerminalMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number };

export interface NowPlaying {
  status: "Playing" | "Paused" | "Stopped";
  player: string;
  artist: string;
  title: string;
  /** Only web URLs; local file:// covers can't be shown on the phone. */
  artUrl: string | null;
  positionSec: number;
  lengthSec: number;
}

export interface MediaState {
  /** null when nothing is playing. */
  nowPlaying: NowPlaying | null;
  volume: { percent: number; muted: boolean } | null;
}

export type MediaAction = "play-pause" | "next" | "previous" | "mute";

// ---- Processes ----

export type ProcessState = "stopped" | "starting" | "running" | "stopping" | "failed";

export interface FieldOption {
  value: string;
  label: string;
  description?: string;
}

/** One input in a process's start wizard. All values travel as strings ("true"/"false" for toggles). */
export interface ProcessField {
  key: string;
  label: string;
  /** Wizard page this field appears on. */
  step: string;
  type: "text" | "password" | "toggle" | "select" | "choice" | "file";
  help?: string;
  placeholder?: string;
  /** Checked before leaving the wizard step. The server validates everything again on start. */
  minLength?: number;
  /** For "select" and "choice". */
  options?: FieldOption[];
  /** "select" only: also offer a text box for a value that isn't in the list. */
  customLabel?: string;
  /** Only show this field when another field has one of these values. */
  showIf?: { key: string; equals: string[] };
  /** "file" only: allowed extensions (lowercase, no dot), and the folder the picker opens in. */
  accept?: string[];
  startDir?: string;
}

export interface InfoItem {
  label: string;
  value: string;
  /** Hidden until tapped (passwords). */
  secret?: boolean;
  /** Shows a copy button. */
  copy?: boolean;
}

export interface ProcessSummary {
  id: string;
  name: string;
  icon: string;
  /** Accent color for the card. */
  color: string;
  description: string;
  state: ProcessState;
  startedAt: string | null;
  installed: boolean;
}

export interface ProcessDetails extends ProcessSummary {
  /** Facts about the running process, e.g. world, players, join code. */
  info: InfoItem[];
  /** Tips such as how to connect. */
  help: string[];
  restart: { label: string; confirm: string };
  /** null if this process has no install/update step. */
  update: { state: ProcessState; label: string } | null;
  /** Set when it's scheduled to stop by itself. */
  stopTimer: StopTimer | null;
}

export interface StopTimer {
  at: string;
  /** Turns the PC off once the process has stopped. */
  shutdown: boolean;
}

export interface ProcessWizard {
  fields: ProcessField[];
  /** Last used values, or defaults. */
  values: Record<string, string>;
}

export type LogSource = "main" | "update";

// ---- Jobs (one-off tasks: downloads, conversions, updates…) ----

export type JobState = "running" | "done" | "failed" | "cancelled";

export interface JobProgress {
  /** 0–100, or null when there's no way to tell. */
  percent: number | null;
  text: string;
}

export interface JobType {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  /** No wizard: starts right away. */
  instant: boolean;
  /** Short result of the last successful run, e.g. "940 ↓ · 520 ↑ Mbps". */
  lastHeadline: string | null;
}

export interface JobSummary {
  id: string;
  type: string;
  title: string;
  icon: string;
  color: string;
  state: JobState;
  createdAt: string;
  finishedAt: string | null;
  progress: JobProgress | null;
  headline: string | null;
}

export interface JobDetails extends JobSummary {
  result: InfoItem[];
  /** Path on the PC (relative to home, e.g. "Downloads/video.mp4") that can be downloaded. */
  outputFile: string | null;
}

export interface JobsOverview {
  types: JobType[];
  jobs: JobSummary[];
}

// ---- Files on the PC ----

export interface FileEntry {
  name: string;
  type: "dir" | "file";
  size: number;
  modified: number;
}

export interface FolderListing {
  /** Relative to home; "" is the home folder itself. */
  path: string;
  entries: FileEntry[];
}

// ---- Games ----

export interface Game {
  id: string;
  name: string;
  store: "steam" | "epic";
  image: string;
  lastPlayed: number | null;
}

export interface RunningGame {
  id: string | null;
  name: string;
  runningSeconds: number;
}

export interface GamesOverview {
  games: Game[];
  running: RunningGame | null;
}

// ---- Hardware ----

export interface HardwareSnapshot {
  cpu: { name: string; usage: number; temp: number | null; freqMhz: number | null; load: number[] };
  gpu: {
    name: string;
    usage: number;
    temp: number;
    memUsedMb: number;
    memTotalMb: number;
    powerW: number;
    powerLimitW: number;
    fan: number;
    clockMhz: number;
  } | null;
  ram: { usedMb: number; totalMb: number; swapUsedMb: number };
  disks: { mount: string; used: number; total: number }[];
  temps: { label: string; value: number }[];
  topProcesses: { name: string; cpu: number; memMb: number }[];
}

// ---- Network ----

export interface NetworkDevice {
  mac: string;
  ip: string;
  name: string | null;
  vendor: string | null;
  label: string | null;
  kind: "pc" | "pi" | "router" | "phone" | "computer" | "tv" | "other";
  online: boolean;
  firstSeen: number | null;
  lastSeen: number | null;
  /** First seen in the last 24 hours. */
  isNew: boolean;
}

// ---- Assistant ----

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Which model answers: the small one on the Pi, the big one on the PC's GPU (only while the PC is on), or the Pi first, handing hard requests to the PC. */
export type BrainChoice = "auto" | "pi" | "pc";

/** Progress of one assistant request, streamed to the browser as it happens (one JSON object per line). */
export type AssistantEvent =
  | { type: "thinking"; brain: "pi" | "pc" }
  | { type: "status"; text: string }
  | { type: "tool"; name: string; args: Record<string, unknown> }
  | { type: "result"; name: string; ok: boolean; output: string }
  | { type: "reply"; text: string }
  | { type: "error"; text: string };
