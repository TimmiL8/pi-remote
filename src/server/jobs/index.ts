import { convert } from "./convert";
import { download } from "./download";
import { speedtest } from "./speedtest";
import { update } from "./update";
import type { JobDefinition } from "./types";

// Every task the Processes tab can run. Add new ones here.
export const jobTypes: JobDefinition[] = [download, convert, speedtest, update];

export function findJobType(id: string): JobDefinition | undefined {
  return jobTypes.find((j) => j.id === id);
}
