import path from "node:path";
import { config } from "../config";
import { runOnPc } from "./ssh";
import { shellQuote } from "./units";
import type { FileEntry, FolderListing } from "../../shared/types";

// Only files inside the PC user's home folder can be reached. Paths are passed around
// relative to home ("Downloads/clip.mp4"), and turned into absolute paths only here.

/** "Downloads/../x" → null; "Downloads/a.mp4" → "/home/tima/Downloads/a.mp4". */
export function resolveHomePath(relative: string): string | null {
  const cleaned = path.posix.normalize(`/${relative.replace(/^~\/?/, "")}`);
  if (cleaned.split("/").some((part) => part === "..")) return null;
  return path.posix.join(config.pc.home, cleaned);
}

export function toHomeRelative(absolute: string): string | null {
  const home = `${config.pc.home}/`;
  return absolute.startsWith(home) ? absolute.slice(home.length) : null;
}

/** Keeps the name readable but harmless: no slashes, no leading dots, not too long. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[/\\\0]/g, "_").replace(/^\.+/, "").trim();
  return cleaned.slice(0, 200) || "file";
}

export async function listFolder(relative: string): Promise<FolderListing | null> {
  const dir = resolveHomePath(relative);
  if (!dir) return null;

  // type (d/f), size, modified, name — hidden files are left out.
  const result = await runOnPc(
    `cd ${shellQuote(dir)} && find . -mindepth 1 -maxdepth 1 ! -name '.*' \\( -type d -o -type f \\) -printf '%y\\t%s\\t%T@\\t%f\\n'`,
  );
  if (!result.ok) return null;

  const entries: FileEntry[] = result.output
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((parts) => parts.length >= 4)
    .map(([type, size, modified, ...name]) => ({
      name: name.join("\t"),
      type: type === "d" ? ("dir" as const) : ("file" as const),
      size: Number(size),
      modified: Math.round(Number(modified)),
    }))
    .sort((a, b) => (a.type !== b.type ? (a.type === "dir" ? -1 : 1) : a.name.localeCompare(b.name)));

  return { path: toHomeRelative(dir) ?? "", entries };
}
