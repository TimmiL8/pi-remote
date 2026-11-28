import { useState } from "react";
import {
  getWizard,
  startProcess,
  getProcess,
  getProcessLogs,
  restartProcess,
  stopProcess,
  updateProcess,
} from "../../api";
import { formatSince } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import InfoGrid from "./InfoGrid";
import LogViewer from "./LogViewer";
import ProcessIcon from "./ProcessIcon";
import StatusPill from "./StatusPill";
import StopTimerPanel from "./StopTimerPanel";
import Wizard from "./Wizard";
import type { LogSource, ProcessDetails, RunResult } from "../../../shared/types";

interface Props {
  id: string;
  onBack: () => void;
  onError: (err: unknown) => void;
}

const POLL_MS = 2000;

export default function ProcessDetail({ id, onBack, onError }: Props) {
  const [details, setDetails] = useState<ProcessDetails | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [source, setSource] = useState<LogSource>("main");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<RunResult | null>(null);

  usePolling(
    () => {
      getProcess(id).then(setDetails).catch(onError);
      getProcessLogs(id, source).then(setLogs).catch(onError);
    },
    POLL_MS,
    [id, source],
  );

  async function act(action: (id: string) => Promise<RunResult>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const result = await action(id);
      setMessage(result.ok ? null : result);
      setDetails(await getProcess(id));
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  function startUpdate() {
    setSource("update");
    setLogs([]);
    act(updateProcess);
  }

  if (!details) return <p className="subtitle">Loading…</p>;

  const { state, update } = details;
  const updating = update !== null && update.state !== "stopped" && update.state !== "failed";
  const up = state === "running" || state === "starting";
  const transitioning = state === "starting" || state === "stopping";

  return (
    <div className="process-detail">
      <button className="back" onClick={onBack}>‹ Processes</button>

      <header className="detail-header">
        <ProcessIcon icon={details.icon} color={details.color} size={64} />
        <div>
          <h2>{details.name}</h2>
          <div className="detail-meta">
            <StatusPill state={state} />
            {details.startedAt && state !== "stopped" && (
              <span className="muted">for {formatSince(details.startedAt)}</span>
            )}
          </div>
        </div>
      </header>

      {!details.installed ? (
        <section className="panel empty">
          <p>
            <strong>Not installed on your PC yet.</strong>
          </p>
          <button className="btn primary" onClick={startUpdate} disabled={busy || updating}>
            {updating ? "Installing…" : "Install"}
          </button>
        </section>
      ) : up || state === "stopping" ? (
        <>
          {details.info.length > 0 && <InfoGrid items={details.info} />}
          {details.help.length > 0 && (
            <ul className="tips">
              {details.help.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          )}
          {state === "running" && (
            <StopTimerPanel id={id} timer={details.stopTimer} onChange={() => getProcess(id).then(setDetails).catch(onError)} onError={onError} />
          )}
          <div className="action-row">
            <button className="btn" onClick={() => act(restartProcess, details.restart.confirm)} disabled={busy || transitioning}>
              ↻ {details.restart.label}
            </button>
            <button
              className="btn danger"
              onClick={() => act(stopProcess, `Stop ${details.name}? The world is saved first.`)}
              disabled={busy || state === "stopping"}
            >
              ■ Stop
            </button>
          </div>
        </>
      ) : (
        <>
          {state === "failed" && (
            <p className="banner error-banner">It stopped unexpectedly. Check the log below.</p>
          )}
          <button className="btn primary big" onClick={() => setWizardOpen(true)} disabled={busy || updating}>
            ▶ Start…
          </button>
          {update && (
            <button className="btn subtle" onClick={startUpdate} disabled={busy || updating}>
              {updating ? "Updating…" : `⟳ ${update.label}`}
            </button>
          )}
        </>
      )}

      {message && <p className="banner error-banner">{message.output}</p>}

      <section className="logs-section">
        <div className="logs-header">
          <h3>Logs</h3>
          {update && (
            <div className="segmented">
              <button className={source === "main" ? "active" : ""} onClick={() => { setSource("main"); setLogs([]); }}>
                Server
              </button>
              <button className={source === "update" ? "active" : ""} onClick={() => { setSource("update"); setLogs([]); }}>
                {details.installed ? "Update" : "Install"}
              </button>
            </div>
          )}
        </div>
        <LogViewer lines={logs} />
      </section>

      {wizardOpen && (
        <Wizard
          title={`Start ${details.name}`}
          icon={details.icon}
          color={details.color}
          load={() => getWizard(id)}
          submit={(values) => startProcess(id, values)}
          onClose={() => setWizardOpen(false)}
          onDone={() => {
            setWizardOpen(false);
            setSource("main");
            getProcess(id).then(setDetails).catch(onError);
          }}
          onError={onError}
        />
      )}
    </div>
  );
}
