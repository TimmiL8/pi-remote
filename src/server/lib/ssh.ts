import fs from "node:fs";
import { Client, type ClientChannel } from "ssh2";
import { config } from "../config";
import type { RunResult } from "../../shared/types";

// The app runs many short commands on the PC (polling status, logs, media…). They all go
// through ONE long-lived SSH connection, each command in its own channel. That's much
// faster than a new login per command, and the PC's SSH server accepts up to 10 channels
// per connection (closing ones still count), so at most MAX_PARALLEL run at once.

const MAX_PARALLEL = 6;

let connecting: Promise<Client> | null = null;

function connect(): Promise<Client> {
  if (connecting) return connecting;
  connecting = new Promise((resolve, reject) => {
    const client = new Client();
    client
      .on("ready", () => resolve(client))
      .on("error", (error) => {
        connecting = null;
        reject(error);
      })
      // Dropped (PC asleep, network blip): the next command reconnects.
      .on("close", () => {
        connecting = null;
      })
      .connect({
        host: config.pc.host,
        username: config.pc.user,
        privateKey: fs.readFileSync(config.pc.sshKey),
        readyTimeout: 5000,
        keepaliveInterval: 15_000,
        keepaliveCountMax: 3,
      });
  });
  return connecting;
}

// ---- Limit how many commands run at the same time ----

let running = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await task();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/**
 * Opens a channel running `command` on the PC. If the PC says it's busy (its limit of
 * channels per connection is reached), waits a moment and tries again.
 */
async function openChannel(command: string, attempt = 1): Promise<ClientChannel> {
  const client = await connect();
  try {
    return await new Promise<ClientChannel>((resolve, reject) => {
      client.exec(command, (error, channel) => (error ? reject(error) : resolve(channel)));
    });
  } catch (error) {
    if (attempt >= 5 || !/open failed/i.test((error as Error).message)) throw error;
    await new Promise((r) => setTimeout(r, 200 * attempt));
    return openChannel(command, attempt + 1);
  }
}

interface RawResult {
  code: number | null;
  stdout: Buffer;
  stderr: Buffer;
  error?: string;
}

function execRaw(command: string, timeoutMs: number): Promise<RawResult> {
  return withSlot(async () => {
    let channel: ClientChannel;
    try {
      channel = await openChannel(command);
    } catch (error) {
      return { code: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), error: (error as Error).message };
    }

    return new Promise<RawResult>((resolve) => {
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      let code: number | null = null;
      const timer = setTimeout(() => {
        channel.close();
        resolve({ code: null, stdout: Buffer.concat(out), stderr: Buffer.concat(err), error: "timed out" });
      }, timeoutMs);

      // Nothing to send: say so right away, or the channel may never fully close.
      channel.end();
      channel.on("data", (d: Buffer) => out.push(d));
      channel.stderr.on("data", (d: Buffer) => err.push(d));
      channel.on("exit", (exitCode: number | null) => {
        code = exitCode;
      });
      channel.on("close", () => {
        clearTimeout(timer);
        resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
      });
    });
  });
}

/** Writes failed commands to the Pi's log (journalctl -u pi-remote) to help track down problems. */
function logFailure(command: string, raw: RawResult) {
  const reason = raw.error ?? `exit ${raw.code}`;
  const stderr = raw.stderr.toString().trim().slice(0, 300) || "(no output)";
  console.error(`[ssh] ${reason}: ${command.trim().slice(0, 100)} :: ${stderr}`);
}

/**
 * Runs a command on the PC over SSH, using the Pi's SSH key (no password).
 * `timeoutMs` bounds how long a stuck command can block.
 */
export async function runOnPc(command: string, timeoutMs = 15_000): Promise<RunResult> {
  const raw = await execRaw(command, timeoutMs);
  const ok = raw.code === 0;
  if (!ok) logFailure(command, raw);
  const output = (raw.stdout.toString() + raw.stderr.toString()).trim();
  return { ok, output: output || (ok ? "Done" : `Command failed (${raw.error ?? `exit ${raw.code}`})`) };
}

/** Like runOnPc, but returns the raw output bytes — for images and other binary data. */
export async function runOnPcBinary(command: string): Promise<{ ok: true; data: Buffer } | { ok: false; error: string }> {
  const raw = await execRaw(command, 30_000);
  if (raw.code !== 0 || raw.stdout.length === 0) {
    if (raw.code !== 0) logFailure(command, raw);
    return { ok: false, error: raw.stderr.toString().trim() || raw.error || "No output" };
  }
  return { ok: true, data: raw.stdout };
}

/**
 * Starts a long-running command with its input/output as a stream, e.g. to pipe a file
 * upload into `cat > file`, or a download out of `cat file`. Doesn't count toward the
 * parallel limit, since it can run for minutes.
 */
export function streamOnPc(command: string): Promise<ClientChannel> {
  return openChannel(command);
}
