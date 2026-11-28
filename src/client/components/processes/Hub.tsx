import { useState, type CSSProperties } from "react";
import { getGames, getJobs } from "../../api";
import { formatDuration, formatSince } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import JobState from "./jobs/JobState";
import ProgressBar from "./jobs/ProgressBar";
import ProcessIcon from "./ProcessIcon";
import ProcessList from "./ProcessList";
import type { GamesOverview, JobsOverview, JobType } from "../../../shared/types";

export type Tool = "games" | "hardware" | "network" | "files";

interface Props {
  onOpenProcess: (id: string) => void;
  onOpenJob: (id: string) => void;
  onStartJob: (type: JobType) => void;
  onOpenTool: (tool: Tool) => void;
  onError: (err: unknown) => void;
}

const TOOLS: { id: Tool; icon: string; color: string; name: string; description: string }[] = [
  { id: "hardware", icon: "🌡️", color: "#f76b15", name: "Hardware monitor", description: "CPU, GPU, temperatures, memory" },
  { id: "network", icon: "📡", color: "#12a594", name: "Wi-Fi devices", description: "Who's on your network" },
  { id: "files", icon: "📁", color: "#3e63dd", name: "Files", description: "Send files between phone and PC" },
];

export default function Hub({ onOpenProcess, onOpenJob, onStartJob, onOpenTool, onError }: Props) {
  const [jobs, setJobs] = useState<JobsOverview | null>(null);
  const [games, setGames] = useState<GamesOverview | null>(null);
  const anyRunning = jobs?.jobs.some((j) => j.state === "running") ?? false;

  // Faster while something is running, so progress bars move.
  usePolling(() => getJobs().then(setJobs).catch(onError), anyRunning ? 2000 : 6000, [anyRunning]);
  usePolling(() => getGames().then(setGames).catch(onError), 10_000);

  const playing = games?.running;

  return (
    <div className="hub">
      <h3 className="section-title">Servers</h3>
      <ProcessList onOpen={onOpenProcess} onError={onError} />

      <h3 className="section-title">Play</h3>
      <button className="process-card games-card" onClick={() => onOpenTool("games")}>
        <ProcessIcon icon="🎮" color="#6e56cf" />
        <span className="process-card-text">
          <strong>Games</strong>
          <span className="muted">
            {playing
              ? `Playing ${playing.name} · ${formatDuration(playing.runningSeconds)}`
              : games
                ? `${games.games.length} games · Steam & Rocket League`
                : "Steam & Rocket League"}
          </span>
        </span>
        {playing ? (
          <span className="pill pill-running">
            <span className="pill-dot" />
            Playing
          </span>
        ) : (
          <span className="chevron">›</span>
        )}
      </button>

      <h3 className="section-title">Tasks</h3>
      <div className="task-grid">
        {(jobs?.types ?? []).map((t) => (
          <button key={t.id} className="task-tile" onClick={() => onStartJob(t)} style={{ "--tile": t.color } as CSSProperties}>
            <ProcessIcon icon={t.icon} color={t.color} size={40} />
            <strong>{t.name}</strong>
            <span className="muted">{t.lastHeadline ?? t.description}</span>
          </button>
        ))}
      </div>

      {jobs && jobs.jobs.length > 0 && (
        <ul className="job-list">
          {jobs.jobs.slice(0, 8).map((j) => (
            <li key={j.id}>
              <button className="job-row" onClick={() => onOpenJob(j.id)}>
                <span className="job-icon">{j.icon}</span>
                <span className="job-text">
                  <strong>{j.title}</strong>
                  {j.state === "running" ? (
                    <ProgressBar progress={j.progress} color={j.color} />
                  ) : (
                    <span className="muted">
                      {j.headline ?? ""}
                      {j.headline ? " · " : ""}
                      {formatSince(j.finishedAt ?? j.createdAt)} ago
                    </span>
                  )}
                </span>
                {j.state !== "running" && <JobState state={j.state} />}
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="section-title">Tools</h3>
      <div className="process-list">
        {TOOLS.map((t) => (
          <button key={t.id} className="process-card" onClick={() => onOpenTool(t.id)}>
            <ProcessIcon icon={t.icon} color={t.color} />
            <span className="process-card-text">
              <strong>{t.name}</strong>
              <span className="muted">{t.description}</span>
            </span>
            <span className="chevron">›</span>
          </button>
        ))}
      </div>
    </div>
  );
}
