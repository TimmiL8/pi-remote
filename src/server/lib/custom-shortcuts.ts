import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config";
import type { CustomShortcut, ShortcutStep } from "../../shared/types";

// Shortcuts made on the site (or by the assistant). Each one is a list of assistant tool calls,
// replayed in order when its button is pressed: no AI involved, so they run instantly.

async function readAll(): Promise<CustomShortcut[]> {
  try {
    return JSON.parse(await fs.readFile(config.customShortcutsFile, "utf8"));
  } catch {
    return [];
  }
}

async function writeAll(list: CustomShortcut[]) {
  await fs.mkdir(path.dirname(config.customShortcutsFile), { recursive: true });
  await fs.writeFile(config.customShortcutsFile, JSON.stringify(list, null, 2), { mode: 0o600 });
}

export const listCustomShortcuts = readAll;

export async function getCustomShortcut(id: string): Promise<CustomShortcut | undefined> {
  return (await readAll()).find((s) => s.id === id);
}

export interface ShortcutInput {
  label: string;
  icon: string;
  description: string;
  steps: ShortcutStep[];
  confirm?: boolean;
}

/** Creates a shortcut, or replaces the one with `id`. */
export async function saveCustomShortcut(input: ShortcutInput, id?: string): Promise<CustomShortcut> {
  const list = await readAll();
  const shortcut: CustomShortcut = {
    id: id ?? `custom-${crypto.randomUUID().slice(0, 8)}`,
    label: input.label.trim().slice(0, 40),
    // One emoji (or a couple of characters); the button only has room for that.
    icon: [...input.icon.trim()].slice(0, 2).join("") || "⭐",
    description: input.description.trim().slice(0, 500),
    steps: input.steps,
    confirm: input.confirm || undefined,
    custom: true,
  };
  const index = list.findIndex((s) => s.id === shortcut.id);
  if (index === -1) list.push(shortcut);
  else list[index] = shortcut;
  await writeAll(list);
  return shortcut;
}

export async function deleteCustomShortcut(id: string): Promise<boolean> {
  const list = await readAll();
  const remaining = list.filter((s) => s.id !== id);
  await writeAll(remaining);
  return remaining.length !== list.length;
}
