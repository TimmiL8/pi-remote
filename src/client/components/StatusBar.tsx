import { useEffect, useState } from "react";
import { getStatus } from "../api";
import type { StatusInfo } from "../../shared/types";
import "./StatusBar.css";

const REFRESH_MS = 5000;

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0 ? `${days}d ${hours}h` : `${hours}h ${minutes}m`;
}

export default function StatusBar({ onError }: { onError: (err: unknown) => void }) {
  const [status, setStatus] = useState<StatusInfo | null>(null);

  useEffect(() => {
    const load = () => getStatus().then(setStatus).catch(onError);
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [onError]);

  if (!status) return <div className="status">Checking…</div>;

  const { pc, pi } = status;
  return (
    <div className="status">
      <span>
        <span className={`dot ${pc.online ? "online" : "offline"}`} />
        PC {pc.online ? "online" : "offline"}
      </span>
      <span>
        Pi {pi.tempC !== null && `${pi.tempC}°C · `}
        {pi.memUsedPercent}% RAM · up {formatUptime(pi.uptimeSeconds)}
      </span>
    </div>
  );
}
