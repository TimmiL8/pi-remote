import type { ProcessState } from "../../../shared/types";

const LABELS: Record<ProcessState, string> = {
  stopped: "Stopped",
  starting: "Starting",
  running: "Running",
  stopping: "Stopping",
  failed: "Crashed",
};

export default function StatusPill({ state }: { state: ProcessState }) {
  return (
    <span className={`pill pill-${state}`}>
      <span className="pill-dot" />
      {LABELS[state]}
    </span>
  );
}
