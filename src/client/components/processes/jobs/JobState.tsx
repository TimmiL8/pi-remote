import type { JobState as State } from "../../../../shared/types";

const LABELS: Record<State, string> = {
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Stopped",
};

// Reuses the process status pill styles: running → amber pulse, done → green, failed → red.
const PILL: Record<State, string> = {
  running: "pill-starting",
  done: "pill-running",
  failed: "pill-failed",
  cancelled: "pill-stopped",
};

export default function JobState({ state }: { state: State }) {
  return (
    <span className={`pill ${PILL[state]}`}>
      <span className="pill-dot" />
      {LABELS[state]}
    </span>
  );
}
