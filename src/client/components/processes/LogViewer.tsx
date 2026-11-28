import { useEffect, useLayoutEffect, useRef, useState } from "react";

function lineClass(line: string): string {
  if (/^(Started|Stopped|Stopping|Starting|Deactivated|Failed|.* Consumed )/.test(line)) return "log-system";
  if (/error|exception|failed/i.test(line)) return "log-error";
  if (/warn/i.test(line)) return "log-warn";
  if (/Got character ZDOID from|Game server connected|join code/i.test(line)) return "log-good";
  return "";
}

export default function LogViewer({ lines }: { lines: string[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  // Stick to the bottom while following.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && follow) box.scrollTop = box.scrollHeight;
  }, [lines, follow]);

  // Re-enable following when the log gets cleared (e.g. a different source).
  useEffect(() => {
    if (lines.length === 0) setFollow(true);
  }, [lines.length]);

  function handleScroll() {
    const box = boxRef.current!;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    setFollow(atBottom);
  }

  return (
    <div className="log-wrap">
      <div className="log" ref={boxRef} onScroll={handleScroll}>
        {lines.length === 0 ? (
          <p className="log-empty">No logs yet.</p>
        ) : (
          lines.map((line, i) => (
            <div key={i} className={lineClass(line)}>
              {line}
            </div>
          ))
        )}
      </div>
      {!follow && (
        <button className="log-jump" onClick={() => setFollow(true)}>
          ↓ Latest
        </button>
      )}
    </div>
  );
}
