import { useEffect, useRef, useState } from "react";
import { takeScreenshot } from "../api";
import "./Screen.css";

const LIVE_INTERVAL_MS = 3000;

export default function Screen({ onError }: { onError: (err: unknown) => void }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [takenAt, setTakenAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function capture() {
    // Skip if the previous screenshot is still on its way (live mode).
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const url = await takeScreenshot();
      setImageUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
      setTakenAt(new Date());
      setError(null);
    } catch (err) {
      onError(err);
      setError(err instanceof Error ? err.message : "Screenshot failed");
      setLive(false);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!live) return;
    capture();
    const timer = setInterval(capture, LIVE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [live]);

  return (
    <section className="screen">
      <div className="screen-actions">
        <button className="primary" onClick={capture} disabled={busy || live}>
          {busy && !live ? "Capturing…" : "📸 Take screenshot"}
        </button>
        <label className="live-toggle">
          <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
          Live
        </label>
      </div>

      {error && <p className="error">{error}</p>}

      {imageUrl && (
        <figure>
          {/* Tap to open full size, where you can pinch-zoom. */}
          <a href={imageUrl} target="_blank" rel="noreferrer">
            <img src={imageUrl} alt="PC screen" />
          </a>
          <figcaption>
            {takenAt?.toLocaleTimeString()}
            {live && " · live"}
            {" · "}
            <a href={imageUrl} download={`screenshot-${takenAt?.toISOString()}.jpg`}>Download</a>
          </figcaption>
        </figure>
      )}
    </section>
  );
}
