import { useEffect, useRef, useState } from "react";
import { askAssistant } from "../api";
import { describeStep } from "../steps";
import type { AssistantEvent, BrainChoice, ChatMessage } from "../../shared/types";
import "./Assistant.css";

const EXAMPLES = [
  "Open Rocket League on the bottom monitor, YouTube Music and Discord split on the top one",
  "Make a shortcut \"Gaming\" that opens Rocket League on the bottom monitor and Discord on the top one",
  "Why is my PC slow? Check what's using the most CPU",
  "What's on my screen right now?",
  "Start the Valheim server with crossplay on",
];

const BRAINS: { id: BrainChoice; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "The PC's AI while the PC is on (smart, ~2 s). When it's off, the Pi's AI does plain commands." },
  { id: "pi", label: "Pi", hint: "Only the small model on the Pi: works with the PC off, ~20 s per answer." },
  { id: "pc", label: "PC", hint: "Only the big model on the PC's graphics card: smart and fast, but only while the PC is on." },
];

/** Where the conversation and the chosen brain are kept between visits, on this phone only. */
const STORAGE_KEY = "pi-remote.assistant";
const BRAIN_KEY = "pi-remote.assistant-brain";

function loadBrain(): BrainChoice {
  try {
    const saved = localStorage.getItem(BRAIN_KEY);
    return saved === "pi" || saved === "pc" ? saved : "auto";
  } catch {
    return "auto";
  }
}

interface Step {
  name: string;
  args: Record<string, unknown>;
  /** Undefined while it runs. */
  ok?: boolean;
  output?: string;
}

interface Turn {
  request: string;
  steps: Step[];
  status: string | null;
  /** Which model answered. */
  brain?: "pi" | "pc";
  reply: string | null;
  error: string | null;
}

function loadTurns(): Turn[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
  } catch {
    return [];
  }
}

/**
 * The PC's model sometimes answers in Markdown despite being asked not to: show **bold** and
 * `code` as such, and drop heading marks, instead of printing the symbols.
 */
function formatReply(text: string) {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .map((part, i) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
      return part;
    });
}

/** The conversation as the model sees it: requests and the final replies. */
function toHistory(turns: Turn[]): ChatMessage[] {
  return turns.flatMap((t) => [
    { role: "user" as const, content: t.request },
    ...(t.reply ? [{ role: "assistant" as const, content: t.reply }] : []),
  ]);
}

export default function Assistant({ onError }: { onError: (err: unknown) => void }) {
  const [turns, setTurns] = useState<Turn[]>(loadTurns);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [brain, setBrain] = useState<BrainChoice>(loadBrain);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-20)));
    } catch {
      // Private mode: the conversation just isn't kept.
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  function chooseBrain(choice: BrainChoice) {
    setBrain(choice);
    try {
      localStorage.setItem(BRAIN_KEY, choice);
    } catch {
      // Not kept; fine.
    }
  }

  /** Updates the newest turn. */
  function updateLast(change: (turn: Turn) => Turn) {
    setTurns((all) => [...all.slice(0, -1), change(all[all.length - 1])]);
  }

  function handleEvent(event: AssistantEvent) {
    updateLast((t) => {
      switch (event.type) {
        case "thinking":
          return { ...t, brain: event.brain, status: event.brain === "pc" ? "Thinking on the PC…" : "Thinking on the Pi…" };
        case "status":
          return { ...t, status: event.text };
        case "tool":
          return { ...t, status: null, steps: [...t.steps, { name: event.name, args: event.args }] };
        case "result": {
          // Fill in the newest step of that name that's still running.
          const steps = [...t.steps];
          const i = steps.findLastIndex((s) => s.name === event.name && s.ok === undefined);
          if (i !== -1) steps[i] = { ...steps[i], ok: event.ok, output: event.output };
          return { ...t, steps };
        }
        case "reply":
          return { ...t, status: null, reply: event.text };
        case "error":
          return { ...t, status: null, error: event.text };
      }
    });
  }

  async function send(request: string) {
    request = request.trim();
    if (!request || busy) return;
    const history = [...toHistory(turns), { role: "user" as const, content: request }];
    setTurns((all) => [...all, { request, steps: [], status: "Sending…", reply: null, error: null }]);
    setText("");
    setBusy(true);
    try {
      await askAssistant(history, brain, handleEvent);
    } catch (err) {
      onError(err);
      updateLast((t) => ({ ...t, status: null, error: err instanceof Error ? err.message : "Couldn't reach the Pi" }));
    } finally {
      // A stream that ended without a reply (e.g. the Pi restarted) shouldn't spin forever.
      updateLast((t) => (t.reply || t.error ? t : { ...t, status: null, error: "No answer came back." }));
      setBusy(false);
    }
  }

  return (
    <section className="assistant">
      <div className="brains" role="radiogroup" aria-label="Which AI answers">
        {BRAINS.map((b) => (
          <button
            key={b.id}
            role="radio"
            aria-checked={brain === b.id}
            className={brain === b.id ? "active" : ""}
            disabled={busy}
            onClick={() => chooseBrain(b.id)}
          >
            {b.label}
          </button>
        ))}
      </div>
      <p className="brain-hint">{BRAINS.find((b) => b.id === brain)?.hint}</p>

      {turns.length === 0 ? (
        <div className="assistant-intro">
          <p className="subtitle">
            Tell your PC what to do: apps, games, windows, music, the Valheim server. Ask about it too (what's
            slowing it down, what's on screen, who's on the Wi-Fi), or have it make you a new shortcut.
          </p>
          <div className="examples">
            {EXAMPLES.map((e) => (
              <button key={e} className="example" onClick={() => send(e)}>{e}</button>
            ))}
          </div>
        </div>
      ) : (
        <div className="turns">
          {turns.map((t, i) => (
            <div key={i} className="turn">
              <p className="bubble user">{t.request}</p>
              {(t.steps.length > 0 || t.status || t.reply || t.error) && (
                <div className="bubble reply">
                  {t.steps.length > 0 && (
                    <ul className="steps">
                      {t.steps.map((s, j) => (
                        <li key={j} className={s.ok === false ? "fail" : ""}>
                          <span className="step-icon">{s.ok === undefined ? "⏳" : s.ok ? "✅" : "❌"}</span>
                          <span>
                            {describeStep(s.name, s.args)}
                            {s.output && <small>{s.output}</small>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.status && <p className="status">{t.status}</p>}
                  {t.reply && <p className="reply-text">{formatReply(t.reply)}</p>}
                  {t.reply && t.brain && <p className="brain-tag">{t.brain === "pc" ? "🧠 PC" : "🍓 Pi"}</p>}
                  {t.error && <p className="error">{t.error}</p>}
                </div>
              )}
            </div>
          ))}
          {!busy && (
            <button className="link clear" onClick={() => setTurns([])}>Clear conversation</button>
          )}
          <div ref={endRef} />
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <textarea
          value={text}
          rows={1}
          placeholder={busy ? "Working on it…" : "What should the PC do?"}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter adds a line.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(text);
            }
          }}
        />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send">
          {busy ? "⏳" : "➤"}
        </button>
      </form>
    </section>
  );
}
