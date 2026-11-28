import { useState } from "react";

interface Props {
  values: number[];
  /** Fixed scale, e.g. 0–100 for percentages, so the line doesn't jump around. */
  max: number;
  unit: string;
  label: string;
  /** Time between readings, for the "… s ago" readout. */
  secondsPerPoint: number;
}

const W = 200;
const H = 44;

/**
 * Small single-series line over the last couple of minutes. Touch or hover shows the value
 * at that point. The line is the data color; text stays in normal text colors.
 */
export default function Sparkline({ values, max, unit, label, secondsPerPoint }: Props) {
  const [active, setActive] = useState<number | null>(null);
  if (values.length < 2) return <div className="sparkline empty" />;

  const step = W / (values.length - 1);
  const y = (v: number) => H - 2 - (Math.min(v, max) / max) * (H - 4);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  function pick(clientX: number, rect: DOMRect) {
    const i = Math.round(((clientX - rect.left) / rect.width) * (values.length - 1));
    setActive(Math.max(0, Math.min(values.length - 1, i)));
  }

  const shown = active ?? values.length - 1;
  return (
    <div
      className="sparkline"
      onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
      onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
      onPointerLeave={() => setActive(null)}
      role="img"
      aria-label={`${label}: last ${values.length} readings, now ${Math.round(values.at(-1)!)}${unit}`}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={H - 1} y2={H - 1} className="spark-base" />
        <polyline points={points} className="spark-line" />
        {active !== null && <line x1={active * step} x2={active * step} y1="0" y2={H} className="spark-cross" />}
      </svg>
      <span className="spark-dot" style={{ left: `${(shown / (values.length - 1)) * 100}%`, top: `${(y(values[shown]) / H) * 100}%` }} />
      {active !== null && (
        <span className="spark-tip">
          {Math.round(values[active])}
          {unit} · {active === values.length - 1 ? "now" : `${Math.round((values.length - 1 - active) * secondsPerPoint)} s ago`}
        </span>
      )}
    </div>
  );
}
