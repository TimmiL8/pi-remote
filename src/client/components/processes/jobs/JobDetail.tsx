import { useState } from "react";
import { cancelJob, deleteJob, downloadUrl, getJob, getJobLogs } from "../../../api";
import { formatSince } from "../../../format";
import { usePolling } from "../../../hooks/usePolling";
import InfoGrid from "../InfoGrid";
import LogViewer from "../LogViewer";
import ProcessIcon from "../ProcessIcon";
import JobState from "./JobState";
import ProgressBar from "./ProgressBar";
import type { JobDetails } from "../../../../shared/types";

interface Props {
  id: string;
  onBack: () => void;
  onError: (err: unknown) => void;
}

export default function JobDetail({ id, onBack, onError }: Props) {
  const [job, setJob] = useState<JobDetails | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  const running = job?.state === "running";
  usePolling(
    () => {
      // Finished jobs don't change, so stop asking once it's done.
      if (job && !running) return;
      getJob(id).then(setJob).catch(onError);
      if (showLogs) getJobLogs(id).then(setLogs).catch(onError);
    },
    1500,
    [id, running, showLogs],
  );

  if (!job) return <p className="subtitle">Loading…</p>;

  async function cancel() {
    if (!window.confirm("Stop this task?")) return;
    await cancelJob(id).catch(onError);
    setJob(await getJob(id));
  }

  async function remove() {
    await deleteJob(id).catch(onError);
    onBack();
  }

  const fileName = job.outputFile?.split("/").pop();

  return (
    <div className="process-detail">
      <button className="back" onClick={onBack}>‹ Processes</button>

      <header className="detail-header">
        <ProcessIcon icon={job.icon} color={job.color} size={64} />
        <div>
          <h2 className="job-title">{job.title}</h2>
          <div className="detail-meta">
            <JobState state={job.state} />
            <span className="muted">
              {running ? `for ${formatSince(job.createdAt)}` : `${formatSince(job.finishedAt ?? job.createdAt)} ago`}
            </span>
          </div>
        </div>
      </header>

      {running && (
        <section className="panel">
          <ProgressBar progress={job.progress} color={job.color} />
          <button className="btn danger full" onClick={cancel}>■ Stop</button>
        </section>
      )}

      {job.result.length > 0 && <InfoGrid items={job.result} />}

      {job.outputFile && (
        <a className="btn primary big link-button" href={downloadUrl(job.outputFile)} download={fileName}>
          📲 Save {fileName} to phone
        </a>
      )}

      {job.state === "failed" && job.result.length === 0 && (
        <p className="banner error-banner">It failed. The log below says why.</p>
      )}

      <section className="logs-section">
        <div className="logs-header">
          <h3>Log</h3>
          <button className="btn subtle small" onClick={() => setShowLogs((s) => !s)}>
            {showLogs ? "Hide" : "Show"}
          </button>
        </div>
        {showLogs && <LogViewer lines={logs} />}
      </section>

      {!running && (
        <button className="btn subtle remove" onClick={remove}>
          Remove from history
        </button>
      )}
    </div>
  );
}
