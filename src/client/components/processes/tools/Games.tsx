import { useState } from "react";
import { getGames, launchGame, quitGame } from "../../../api";
import { formatAgo, formatDuration } from "../../../format";
import { usePolling } from "../../../hooks/usePolling";
import type { Game, GamesOverview } from "../../../../shared/types";

interface Props {
  onBack: () => void;
  onError: (err: unknown) => void;
}

export default function Games({ onBack, onError }: Props) {
  const [data, setData] = useState<GamesOverview | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  usePolling(() => getGames().then(setData).catch(onError), 5000);

  async function launch(game: Game) {
    if (data?.running && !window.confirm(`${data.running.name} is running. Start ${game.name} anyway?`)) return;
    setBusy(game.id);
    setMessage(null);
    try {
      const result = await launchGame(game.id);
      setMessage(result.ok ? `Starting ${game.name} on your PC…` : result.output);
    } catch (err) {
      onError(err);
    } finally {
      // Games take a while to show up as running; keep the spinner briefly.
      setTimeout(() => setBusy(null), 4000);
    }
  }

  async function quit() {
    if (!data?.running || !window.confirm(`Quit ${data.running.name}? Unsaved progress is lost.`)) return;
    setBusy("quit");
    try {
      const result = await quitGame();
      setMessage(result.output);
      setData(await getGames());
    } catch (err) {
      onError(err);
    } finally {
      setBusy(null);
    }
  }

  const games = (data?.games ?? []).filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase()));
  const running = data?.running;

  return (
    <div className="games">
      <button className="back" onClick={onBack}>‹ Processes</button>
      <h2 className="tool-title">🎮 Games</h2>

      {running && (
        <section className="now-playing-game">
          <span className="pill pill-running">
            <span className="pill-dot" />
            Playing
          </span>
          <strong>{running.name}</strong>
          <span className="muted">for {formatDuration(running.runningSeconds)}</span>
          <button className="btn danger" onClick={quit} disabled={busy === "quit"}>
            {busy === "quit" ? "Quitting…" : "■ Quit game"}
          </button>
        </section>
      )}

      {message && <p className="banner info-banner">{message}</p>}

      <input
        className="input search"
        type="search"
        placeholder={`Search ${data?.games.length ?? ""} games`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {!data ? (
        <p className="subtitle">Loading your library…</p>
      ) : (
        <div className="game-grid">
          {games.map((g) => (
            <button
              key={g.id}
              className={`game ${running?.id === g.id ? "playing" : ""}`}
              onClick={() => launch(g)}
              disabled={busy !== null}
            >
              <span className="game-cover">
                <img
                  src={g.image}
                  alt=""
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.visibility = "hidden";
                  }}
                />
                <span className="cover-fallback">{g.name}</span>
                {g.store === "epic" && <span className="store-badge">Epic</span>}
                {busy === g.id && <span className="launching">Starting…</span>}
              </span>
              <span className="game-name">{g.name}</span>
              <span className="muted game-played">{g.lastPlayed ? formatAgo(g.lastPlayed) : "Never played"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
