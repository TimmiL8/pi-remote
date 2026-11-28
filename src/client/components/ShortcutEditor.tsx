import { useState } from "react";
import { deleteShortcut, planShortcut, saveShortcut } from "../api";
import { describeStep } from "../steps";
import type { CustomShortcut, ShortcutStep } from "../../shared/types";

interface Props {
  /** null for a new shortcut. */
  shortcut: CustomShortcut | null;
  onError: (err: unknown) => void;
  /** `changed`: something was saved or deleted, so the list should reload. */
  onClose: (changed: boolean) => void;
}

/**
 * Making a shortcut: describe it in your own words, the assistant's model turns that into steps,
 * you check them and save. The saved steps then run without any AI.
 */
export default function ShortcutEditor({ shortcut, onError, onClose }: Props) {
  const [icon, setIcon] = useState(shortcut?.icon ?? "⭐");
  const [label, setLabel] = useState(shortcut?.label ?? "");
  const [description, setDescription] = useState(shortcut?.description ?? "");
  const [steps, setSteps] = useState<ShortcutStep[]>(shortcut?.steps ?? []);
  const [confirm, setConfirm] = useState(shortcut?.confirm ?? false);
  const [busy, setBusy] = useState<"plan" | "save" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function build() {
    setBusy("plan");
    setError(null);
    setNote(null);
    try {
      const plan = await planShortcut(description);
      if ("error" in plan) {
        setError(plan.error);
      } else {
        setSteps(plan.steps);
        setNote(plan.brain === "pc" ? "Built by the PC's AI. Check the steps." : "Built by the Pi's AI. Check the steps.");
      }
    } catch (err) {
      onError(err);
      setError("Couldn't reach the Pi.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const result = await saveShortcut({ label, icon, description, steps, confirm }, shortcut?.id);
      if (result.ok) onClose(true);
      else setError(result.output);
    } catch (err) {
      onError(err);
      setError("Couldn't reach the Pi.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!shortcut || !window.confirm(`Delete "${shortcut.label}"?`)) return;
    try {
      await deleteShortcut(shortcut.id);
      onClose(true);
    } catch (err) {
      onError(err);
      setError("Couldn't reach the Pi.");
    }
  }

  const moveStep = (from: number, to: number) =>
    setSteps((all) => {
      const next = [...all];
      const [step] = next.splice(from, 1);
      next.splice(to, 0, step);
      return next;
    });

  return (
    <div className="sheet-backdrop" onClick={() => busy === null && onClose(false)}>
      <section className="sheet" role="dialog" aria-label={shortcut ? "Edit shortcut" : "New shortcut"} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-header">
          <div>
            <h2>{shortcut ? "Edit shortcut" : "New shortcut"}</h2>
          </div>
          <button className="close" onClick={() => onClose(false)} disabled={busy !== null} aria-label="Close">✕</button>
        </header>

        <div className="sheet-body shortcut-editor">
          <div className="name-row">
            <input className="input icon-input" value={icon} onChange={(e) => setIcon(e.target.value)} aria-label="Icon (an emoji)" maxLength={8} />
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name, e.g. Gaming" maxLength={40} />
          </div>

          <label className="editor-label" htmlFor="shortcut-description">What should it do?</label>
          <textarea
            id="shortcut-description"
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="Open Rocket League on the bottom monitor, YouTube Music and Discord split on the top one, volume 40"
          />
          <button className="btn full" onClick={build} disabled={busy !== null || !description.trim()}>
            {busy === "plan" ? "Building… (up to ~30 s on the Pi)" : steps.length ? "✨ Rebuild steps" : "✨ Build steps"}
          </button>

          {note && <p className="editor-note">{note}</p>}

          {steps.length > 0 && (
            <ol className="editor-steps">
              {steps.map((step, i) => (
                <li key={i}>
                  <span>{describeStep(step.tool, step.args)}</span>
                  <span className="step-actions">
                    <button className="link" disabled={i === 0} onClick={() => moveStep(i, i - 1)} aria-label="Move up">↑</button>
                    <button className="link" onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label="Remove step">✕</button>
                  </span>
                </li>
              ))}
            </ol>
          )}

          <label className="editor-check">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            Ask "Are you sure?" before running
          </label>

          {error && <p className="error">{error}</p>}
          {shortcut && (
            <button className="btn subtle full" onClick={remove} disabled={busy !== null}>🗑 Delete shortcut</button>
          )}
        </div>

        <footer className="sheet-footer">
          <button className="btn" onClick={() => onClose(false)} disabled={busy !== null}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={busy !== null || !label.trim() || !steps.length}>
            {busy === "save" ? "Saving…" : "Save"}
          </button>
        </footer>
      </section>
    </div>
  );
}
