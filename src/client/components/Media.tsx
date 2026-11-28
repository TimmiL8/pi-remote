import { useEffect, useRef, useState } from "react";
import { getMedia, mediaAction, setVolume } from "../api";
import type { MediaAction, MediaState } from "../../shared/types";
import "./Media.css";

const REFRESH_MS = 3000;

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export default function Media({ onError }: { onError: (err: unknown) => void }) {
  const [state, setState] = useState<MediaState | null>(null);
  // While dragging the slider, show the dragged value instead of the polled one.
  const [draggedVolume, setDraggedVolume] = useState<number | null>(null);
  const volumeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const refresh = () => getMedia().then(setState).catch(onError);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  async function handleAction(action: MediaAction) {
    await mediaAction(action).catch(onError);
    refresh();
  }

  function handleVolume(percent: number) {
    setDraggedVolume(percent);
    // Wait until the finger stops moving before sending, instead of on every pixel.
    clearTimeout(volumeTimer.current);
    volumeTimer.current = setTimeout(async () => {
      await setVolume(percent).catch(onError);
      await refresh();
      setDraggedVolume(null);
    }, 250);
  }

  if (!state) return <p className="subtitle">Loading…</p>;

  const { nowPlaying, volume } = state;
  const shownVolume = draggedVolume ?? volume?.percent ?? 0;

  return (
    <section className="media">
      {nowPlaying ? (
        <div className="now-playing">
          {nowPlaying.artUrl ? (
            <img className="cover" src={nowPlaying.artUrl} alt="" />
          ) : (
            <div className="cover placeholder">🎵</div>
          )}
          <div className="track">
            <strong className="title">{nowPlaying.title || "Unknown title"}</strong>
            <span className="artist">{nowPlaying.artist}</span>
            <span className="player">{nowPlaying.player} · {nowPlaying.status}</span>
          </div>
          {nowPlaying.lengthSec > 0 && (
            <div className="progress">
              <div className="bar">
                <div style={{ width: `${(nowPlaying.positionSec / nowPlaying.lengthSec) * 100}%` }} />
              </div>
              <span>{formatTime(nowPlaying.positionSec)}</span>
              <span>{formatTime(nowPlaying.lengthSec)}</span>
            </div>
          )}
        </div>
      ) : (
        <p className="subtitle">Nothing is playing on the PC.</p>
      )}

      <div className="controls">
        <button onClick={() => handleAction("previous")} aria-label="Previous">⏮</button>
        <button className="play" onClick={() => handleAction("play-pause")} aria-label="Play or pause">
          {nowPlaying?.status === "Playing" ? "⏸" : "▶"}
        </button>
        <button onClick={() => handleAction("next")} aria-label="Next">⏭</button>
      </div>

      {volume && (
        <div className="volume">
          <button onClick={() => handleAction("mute")} aria-label="Mute">
            {volume.muted ? "🔇" : "🔊"}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={shownVolume}
            onChange={(e) => handleVolume(Number(e.target.value))}
          />
          <span>{shownVolume}%</span>
        </div>
      )}
    </section>
  );
}
