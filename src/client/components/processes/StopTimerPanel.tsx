import { useState } from "react";
import { cancelStopTimer, setStopTimer } from "../../api";
import { formatDuration } from "../../format";
import type { RunResult, StopTimer } from "../../../shared/types";

interface Props {
  id: string;
  timer: StopTimer | null;
  onChange: () => void;
  onError: (err: unknown) => void;
}

const HOURS = [1, 2, 3, 4, 6, 8];

const clock = (date: Date) => date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "Stop later": saves and stops the process at a set time, and can turn the PC off after. */
export default function StopTimerPanel({ id, timer, onChange, onError }: Props) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(3);
  const [shutdown, setShutdown] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run(action: () => Promise<RunResult>) {
    setBusy(true);
    try {
      const result = await action();
      setMessage(result.ok ? null : result.output);
      if (result.ok) setOpen(false);
      onChange();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  if (timer) {
    const at = new Date(timer.at);
    return (
      <section className="panel stop-timer">
        <div className="stop-timer-row">
          <span>
            <strong>⏲ Stops at {clock(at)}</strong>
            <span className="help">
              In {formatDuration((at.getTime() - Date.now()) / 1000)} · saves first
              {timer.shutdown ? ", then turns off the PC" : ""}
            </span>
          </span>
          <button className="btn subtle" onClick={() => run(() => cancelStopTimer(id))} disabled={busy}>
            Cancel
          </button>
        </div>
        {message && <p className="banner error-banner">{message}</p>}
      </section>
    );
  }

  if (!open) {
    return (
      <button className="btn subtle" onClick={() => setOpen(true)}>
        ⏲ Stop later…
      </button>
    );
  }

  const at = new Date(Date.now() + hours * 3_600_000);
  return (
    <section className="panel stop-timer">
      <h3>Stop later</h3>
      <div className="choice-grid">
        {HOURS.map((h) => (
          <button key={h} className={`choice ${hours === h ? "selected" : ""}`} onClick={() => setHours(h)}>
            <strong>{h} h</strong>
            <span className="muted">at {clock(new Date(Date.now() + h * 3_600_000))}</span>
          </button>
        ))}
      </div>
      <label className="toggle-row">
        <span>
          <strong>Then turn off the PC</strong>
          <span className="help">After the world is saved and the server has stopped.</span>
        </span>
        <input type="checkbox" className="switch" checked={shutdown} onChange={(e) => setShutdown(e.target.checked)} />
      </label>
      {message && <p className="banner error-banner">{message}</p>}
      <div className="action-row">
        <button className="btn" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => run(() => setStopTimer(id, hours * 60, shutdown))} disabled={busy}>
          Stop at {clock(at)}
        </button>
      </div>
    </section>
  );
}
