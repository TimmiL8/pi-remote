import { useCallback, useEffect, useState } from "react";
import { getShortcuts, runShortcut } from "../api";
import ShortcutEditor from "./ShortcutEditor";
import type { CustomShortcut, RunResult, ShortcutInfo } from "../../shared/types";
import "./Shortcuts.css";

type Item = ShortcutInfo | CustomShortcut;

const isCustom = (s: Item): s is CustomShortcut => s.custom === true;

export default function Shortcuts({ onError }: { onError: (err: unknown) => void }) {
  const [shortcuts, setShortcuts] = useState<Item[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<(RunResult & { label: string }) | null>(null);
  const [editing, setEditing] = useState(false);
  /** The shortcut open in the editor; null for a new one, undefined when the editor is closed. */
  const [editorFor, setEditorFor] = useState<CustomShortcut | null | undefined>(undefined);

  const load = useCallback(() => {
    getShortcuts().then(setShortcuts).catch(onError);
  }, [onError]);

  useEffect(load, [load]);

  async function handleClick(shortcut: Item) {
    if (editing) {
      if (isCustom(shortcut)) setEditorFor(shortcut);
      return;
    }
    if (shortcut.confirm && !window.confirm(`${shortcut.label}?`)) return;

    setRunning(shortcut.id);
    try {
      const res = await runShortcut(shortcut.id);
      setResult({ ...res, label: shortcut.label });
    } catch (err) {
      onError(err);
      setResult({ ok: false, output: "Could not reach the Pi", label: shortcut.label });
    } finally {
      setRunning(null);
    }
  }

  const hasCustom = shortcuts.some(isCustom);

  return (
    <>
      <div className="grid">
        {shortcuts.map((s) => (
          <button
            key={s.id}
            className={`shortcut${editing && !isCustom(s) ? " dimmed" : ""}`}
            disabled={running !== null || (editing && !isCustom(s))}
            onClick={() => handleClick(s)}
          >
            {editing && isCustom(s) && <span className="edit-badge" aria-hidden="true">✏️</span>}
            <span className="icon">{running === s.id ? "⏳" : s.icon}</span>
            <span className="label">{s.label}</span>
          </button>
        ))}
        <button className="shortcut new" onClick={() => setEditorFor(null)}>
          <span className="icon">＋</span>
          <span className="label">New shortcut</span>
        </button>
      </div>

      {hasCustom && (
        <button className="link edit-toggle" onClick={() => setEditing(!editing)}>
          {editing ? "Done" : "Edit my shortcuts"}
        </button>
      )}

      {result && !editing && (
        <section className={`result ${result.ok ? "ok" : "fail"}`}>
          <strong>{result.ok ? "✅" : "❌"} {result.label}</strong>
          <pre>{result.output}</pre>
        </section>
      )}

      {editorFor !== undefined && (
        <ShortcutEditor
          shortcut={editorFor}
          onError={onError}
          onClose={(changed) => {
            setEditorFor(undefined);
            if (changed) load();
          }}
        />
      )}
    </>
  );
}
