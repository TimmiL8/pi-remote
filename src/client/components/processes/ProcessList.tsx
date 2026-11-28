import { useState } from "react";
import { getProcesses } from "../../api";
import { formatSince } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import ProcessIcon from "./ProcessIcon";
import StatusPill from "./StatusPill";
import type { ProcessSummary } from "../../../shared/types";

interface Props {
  onOpen: (id: string) => void;
  onError: (err: unknown) => void;
}

export default function ProcessList({ onOpen, onError }: Props) {
  const [list, setList] = useState<ProcessSummary[] | null>(null);

  usePolling(() => getProcesses().then(setList).catch(onError), 5000);

  if (!list) return <p className="subtitle">Loading…</p>;

  return (
    <div className="process-list">
      {list.map((p) => (
        <button key={p.id} className="process-card" onClick={() => onOpen(p.id)}>
          <ProcessIcon icon={p.icon} color={p.color} />
          <span className="process-card-text">
            <strong>{p.name}</strong>
            <span className="muted">
              {!p.installed
                ? "Not installed"
                : p.startedAt && p.state !== "stopped"
                  ? `Up ${formatSince(p.startedAt)}`
                  : p.description}
            </span>
          </span>
          <StatusPill state={p.state} />
        </button>
      ))}
    </div>
  );
}
