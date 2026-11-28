import type { CSSProperties } from "react";
import type { JobProgress } from "../../../../shared/types";

/** A filled bar when the percentage is known; a moving stripe when it isn't. */
export default function ProgressBar({ progress, color }: { progress: JobProgress | null; color: string }) {
  const percent = progress?.percent ?? null;
  return (
    <div className="job-progress" style={{ "--job": color } as CSSProperties}>
      <div className="progress-track">
        {percent === null ? (
          <div className="indeterminate" />
        ) : (
          <div style={{ width: `${Math.max(2, Math.min(100, percent))}%` }} />
        )}
      </div>
      <div className="progress-text">
        <span>{progress?.text ?? "Starting…"}</span>
        {percent !== null && <strong>{Math.floor(percent)}%</strong>}
      </div>
    </div>
  );
}
