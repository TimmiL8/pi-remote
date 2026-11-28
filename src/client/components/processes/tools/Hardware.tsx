import { useRef, useState } from "react";
import { getHardware } from "../../../api";
import { formatBytes } from "../../../format";
import { usePolling } from "../../../hooks/usePolling";
import Sparkline from "./Sparkline";
import type { HardwareSnapshot } from "../../../../shared/types";

const POLL_SECONDS = 2;
/** About two minutes of history for the charts. */
const HISTORY = 60;

type Level = "ok" | "warn" | "hot";

/** Severity comes with a word, so it never relies on color alone. */
const LEVEL_TEXT: Record<Level, string> = { ok: "", warn: "Warm", hot: "Hot" };

const tempLevel = (c: number | null, warn: number, hot: number): Level => (c === null ? "ok" : c >= hot ? "hot" : c >= warn ? "warn" : "ok");
const loadLevel = (percent: number): Level => (percent >= 95 ? "hot" : percent >= 80 ? "warn" : "ok");

function Meter({ percent, level, label }: { percent: number; level: Level; label: string }) {
  return (
    <div className={`meter meter-${level}`} role="meter" aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </div>
  );
}

function Temp({ value, level }: { value: number | null; level: Level }) {
  if (value === null) return <span className="muted">—</span>;
  return (
    <span className={`temp temp-${level}`}>
      {level !== "ok" && <span aria-hidden="true">{level === "hot" ? "🔥 " : "▲ "}</span>}
      {Math.round(value)}°C {LEVEL_TEXT[level] && <small>{LEVEL_TEXT[level]}</small>}
    </span>
  );
}

interface History {
  cpu: number[];
  gpu: number[];
}

export default function Hardware({ onBack, onError }: { onBack: () => void; onError: (err: unknown) => void }) {
  const [hw, setHw] = useState<HardwareSnapshot | null>(null);
  const [error, setError] = useState(false);
  const history = useRef<History>({ cpu: [], gpu: [] });

  usePolling(() => {
    getHardware()
      .then((snapshot) => {
        const h = history.current;
        const push = (list: number[], v: number | null | undefined) => {
          if (v === null || v === undefined) return;
          list.push(v);
          if (list.length > HISTORY) list.shift();
        };
        push(h.cpu, snapshot.cpu.usage);
        push(h.gpu, snapshot.gpu?.usage);
        setHw(snapshot);
        setError(false);
      })
      .catch((err) => {
        onError(err);
        setError(true);
      });
  }, POLL_SECONDS * 1000);

  const h = history.current;

  return (
    <div className="hardware">
      <button className="back" onClick={onBack}>‹ Processes</button>
      <h2 className="tool-title">🌡️ Hardware</h2>

      {error && <p className="banner error-banner">Can't reach the PC's sensors right now.</p>}
      {!hw ? (
        <p className="subtitle">Reading sensors…</p>
      ) : (
        <>
          <section className="hw-card">
            <header>
              <span className="hw-kind">CPU</span>
              <span className="muted hw-name">{hw.cpu.name}</span>
            </header>
            <div className="hw-main">
              <span className="hw-big">{hw.cpu.usage}%</span>
              <Temp value={hw.cpu.temp} level={tempLevel(hw.cpu.temp, 80, 90)} />
            </div>
            <Meter percent={hw.cpu.usage} level={loadLevel(hw.cpu.usage)} label="CPU usage" />
            <Sparkline values={h.cpu} max={100} unit="%" label="CPU usage" secondsPerPoint={POLL_SECONDS} />
            <dl className="hw-stats">
              <div><dt>Clock</dt><dd>{hw.cpu.freqMhz ? `${(hw.cpu.freqMhz / 1000).toFixed(1)} GHz` : "—"}</dd></div>
              <div><dt>Load (1 min)</dt><dd>{hw.cpu.load[0]?.toFixed(2)}</dd></div>
            </dl>
          </section>

          {hw.gpu && (
            <section className="hw-card">
              <header>
                <span className="hw-kind">GPU</span>
                <span className="muted hw-name">{hw.gpu.name}</span>
              </header>
              <div className="hw-main">
                <span className="hw-big">{hw.gpu.usage}%</span>
                <Temp value={hw.gpu.temp} level={tempLevel(hw.gpu.temp, 78, 87)} />
              </div>
              <Meter percent={hw.gpu.usage} level={loadLevel(hw.gpu.usage)} label="GPU usage" />
              <Sparkline values={h.gpu} max={100} unit="%" label="GPU usage" secondsPerPoint={POLL_SECONDS} />
              <dl className="hw-stats">
                <div>
                  <dt>Video memory</dt>
                  <dd>{(hw.gpu.memUsedMb / 1024).toFixed(1)} / {(hw.gpu.memTotalMb / 1024).toFixed(0)} GB</dd>
                </div>
                <div><dt>Power</dt><dd>{Math.round(hw.gpu.powerW)} / {Math.round(hw.gpu.powerLimitW)} W</dd></div>
                <div><dt>Clock</dt><dd>{hw.gpu.clockMhz} MHz</dd></div>
                <div><dt>Fan</dt><dd>{hw.gpu.fan === 0 ? "Off (quiet)" : `${hw.gpu.fan}%`}</dd></div>
              </dl>
            </section>
          )}

          <section className="hw-card">
            <header><span className="hw-kind">Memory</span></header>
            <div className="hw-main">
              <span className="hw-big">{(hw.ram.usedMb / 1024).toFixed(1)} GB</span>
              <span className="muted">of {(hw.ram.totalMb / 1024).toFixed(0)} GB</span>
            </div>
            <Meter percent={(hw.ram.usedMb / hw.ram.totalMb) * 100} level={loadLevel((hw.ram.usedMb / hw.ram.totalMb) * 100)} label="Memory used" />
            {hw.ram.swapUsedMb > 0 && <p className="muted hw-note">Swap in use: {(hw.ram.swapUsedMb / 1024).toFixed(1)} GB</p>}
          </section>

          {hw.disks.map((d) => (
            <section className="hw-card" key={d.mount}>
              <header>
                <span className="hw-kind">Disk</span>
                <span className="muted hw-name">{d.mount}</span>
              </header>
              <div className="hw-main">
                <span className="hw-big">{formatBytes(d.total - d.used)}</span>
                <span className="muted">free of {formatBytes(d.total)}</span>
              </div>
              <Meter percent={(d.used / d.total) * 100} level={loadLevel((d.used / d.total) * 100)} label={`Disk ${d.mount} used`} />
            </section>
          ))}

          <section className="hw-card">
            <header><span className="hw-kind">Temperatures</span></header>
            <dl className="hw-stats">
              {hw.temps.map((t) => (
                <div key={t.label}>
                  <dt>{t.label}</dt>
                  <dd><Temp value={t.value} level={tempLevel(t.value, 65, 75)} /></dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="hw-card">
            <header><span className="hw-kind">Busiest programs</span></header>
            <table className="top-table">
              <thead>
                <tr><th>Program</th><th>CPU</th><th>Memory</th></tr>
              </thead>
              <tbody>
                {hw.topProcesses.map((p, i) => (
                  <tr key={i}>
                    <td>{p.name}</td>
                    <td>{p.cpu.toFixed(0)}%</td>
                    <td>{p.memMb >= 1024 ? `${(p.memMb / 1024).toFixed(1)} GB` : `${p.memMb} MB`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted hw-note">CPU % is per core, so a busy program can show over 100%.</p>
          </section>
        </>
      )}
    </div>
  );
}
