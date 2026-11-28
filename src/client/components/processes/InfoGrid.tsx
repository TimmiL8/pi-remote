import { useState } from "react";
import type { InfoItem } from "../../../shared/types";

function InfoCell({ item }: { item: InfoItem }) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const hidden = item.secret && !revealed;

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.value);
    } catch {
      // Clipboard needs HTTPS on most phones; fall back to a prompt they can copy from.
      window.prompt("Copy:", item.value);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="info-cell">
      <span className="info-label">{item.label}</span>
      <span className="info-value">
        <span
          className={item.secret ? "secret" : undefined}
          onClick={item.secret ? () => setRevealed((r) => !r) : undefined}
        >
          {hidden ? "••••••" : item.value}
        </span>
        {item.copy && (
          <button className="copy" onClick={copy} aria-label={`Copy ${item.label}`}>
            {copied ? "✓" : "⧉"}
          </button>
        )}
      </span>
    </div>
  );
}

export default function InfoGrid({ items }: { items: InfoItem[] }) {
  return (
    <div className="info-grid">
      {items.map((item) => (
        <InfoCell key={item.label} item={item} />
      ))}
    </div>
  );
}
