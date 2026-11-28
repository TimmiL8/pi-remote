import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config";

// Remembers the values last used to start each process, so the wizard is pre-filled
// and Restart knows what to run. Stored on the Pi, readable only by its user.

type Store = Record<string, Record<string, string>>;

async function readStore(): Promise<Store> {
  try {
    return JSON.parse(await fs.readFile(config.processValuesFile, "utf8"));
  } catch {
    return {};
  }
}

export async function getValues(processId: string): Promise<Record<string, string> | undefined> {
  return (await readStore())[processId];
}

export async function saveValues(processId: string, values: Record<string, string>): Promise<void> {
  const store = await readStore();
  store[processId] = values;
  await fs.mkdir(path.dirname(config.processValuesFile), { recursive: true });
  await fs.writeFile(config.processValuesFile, JSON.stringify(store, null, 2), { mode: 0o600 });
}
