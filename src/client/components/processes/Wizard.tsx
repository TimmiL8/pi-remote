import { useEffect, useMemo, useState } from "react";
import ProcessIcon from "./ProcessIcon";
import FileBrowser from "./tools/FileBrowser";
import type { ProcessField, ProcessWizard, RunResult } from "../../../shared/types";

interface Props {
  /** e.g. "Start Valheim server", "Convert" */
  title: string;
  icon: string;
  color: string;
  load: () => Promise<ProcessWizard>;
  submit: (values: Record<string, string>) => Promise<RunResult>;
  submitLabel?: string;
  /** Pre-fills values on top of what `load` returns (e.g. a file picked elsewhere). */
  initialValues?: Record<string, string>;
  onClose: () => void;
  onDone: (result: RunResult) => void;
  onError: (err: unknown) => void;
}

const REVIEW = "Review";

// ---- Field inputs ----

interface FieldProps {
  field: ProcessField;
  value: string;
  onChange: (value: string) => void;
}

function SelectField({ field, value, onChange }: FieldProps) {
  const options = field.options ?? [];
  const isCustom = !options.some((o) => o.value === value) && (value !== "" || options.length === 0);
  const [custom, setCustom] = useState(isCustom);

  return (
    <div className="option-list">
      {options.map((o) => (
        <button
          key={o.value}
          className={`option ${!custom && value === o.value ? "selected" : ""}`}
          onClick={() => {
            setCustom(false);
            onChange(o.value);
          }}
        >
          <span className="radio" />
          <span>
            <strong>{o.label}</strong>
            {o.description && <span className="muted">{o.description}</span>}
          </span>
        </button>
      ))}
      {field.customLabel && (
        <div className={`option custom ${custom ? "selected" : ""}`}>
          <button
            className="option-head"
            onClick={() => {
              setCustom(true);
              onChange("");
            }}
          >
            <span className="radio" />
            <strong>＋ {field.customLabel}</strong>
          </button>
          {custom && (
            <>
              <input
                className="input"
                autoFocus
                placeholder="Name"
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
              {field.help && <span className="help">{field.help}</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ChoiceField({ field, value, onChange }: FieldProps) {
  return (
    <div className="choice-grid">
      {(field.options ?? []).map((o) => (
        <button key={o.value} className={`choice ${value === o.value ? "selected" : ""}`} onClick={() => onChange(o.value)}>
          <strong>{o.label}</strong>
          {o.description && <span className="muted">{o.description}</span>}
        </button>
      ))}
    </div>
  );
}

function ToggleField({ field, value, onChange }: FieldProps) {
  const on = value === "true";
  return (
    <label className="toggle-row">
      <span>
        <strong>{field.label}</strong>
        {field.help && <span className="help">{field.help}</span>}
      </span>
      <input type="checkbox" className="switch" checked={on} onChange={(e) => onChange(String(e.target.checked))} />
    </label>
  );
}

function TextField({ field, value, onChange }: FieldProps) {
  const [shown, setShown] = useState(false);
  const isPassword = field.type === "password";
  return (
    <label className="text-field">
      <strong>{field.label}</strong>
      <span className="input-wrap">
        <input
          className="input"
          type={isPassword && !shown ? "password" : "text"}
          placeholder={field.placeholder}
          value={value}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />
        {isPassword && (
          <button type="button" className="eye" onClick={() => setShown((s) => !s)}>
            {shown ? "Hide" : "Show"}
          </button>
        )}
      </span>
      {field.help && <span className="help">{field.help}</span>}
    </label>
  );
}

function FileField({ field, value, onChange, onError }: FieldProps & { onError: (err: unknown) => void }) {
  return (
    <div className="field-file">
      {value && (
        <p className="chosen">
          Chosen: <strong>{value.split("/").pop()}</strong>
        </p>
      )}
      <FileBrowser
        startDir={value ? value.split("/").slice(0, -1).join("/") : field.startDir}
        accept={field.accept}
        selected={value}
        onFile={(path) => onChange(path)}
        onError={onError}
      />
    </div>
  );
}

function Field(props: FieldProps & { onError: (err: unknown) => void }) {
  switch (props.field.type) {
    case "file":
      return <FileField {...props} />;
    case "select":
      return <SelectField {...props} />;
    case "choice":
      return <ChoiceField {...props} />;
    case "toggle":
      return <ToggleField {...props} />;
    default:
      return <TextField {...props} />;
  }
}

/** How a value reads on the review page. */
function displayValue(field: ProcessField, value: string): string {
  if (field.type === "file") return value.split("/").pop() ?? value;
  if (field.type === "password") return "•".repeat(Math.min(value.length, 10));
  if (field.type === "toggle") return value === "true" ? "On" : "Off";
  const option = field.options?.find((o) => o.value === value);
  if (option) return option.label;
  return field.type === "select" ? `${value} (new)` : value;
}

// ---- Wizard ----

/** Fields hidden by `showIf` (e.g. image options when converting a video) don't count. */
const isVisible = (field: ProcessField, values: Record<string, string>) =>
  !field.showIf || field.showIf.equals.includes(values[field.showIf.key] ?? "");

export default function Wizard(props: Props) {
  const { title, icon, color, load, submit, submitLabel = "▶ Start", initialValues, onClose, onDone, onError } = props;
  const [wizard, setWizard] = useState<ProcessWizard | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [stepIndex, setStepIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    load()
      .then((w) => {
        setWizard(w);
        setValues({ ...w.values, ...initialValues });
      })
      .catch(onError);
    // Load once when the wizard opens.
  }, []);

  const visibleFields = (wizard?.fields ?? []).filter((f) => isVisible(f, values));
  const steps = useMemo(() => [...new Set(visibleFields.map((f) => f.step)), REVIEW], [visibleFields.map((f) => f.step).join()]);
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const fields = visibleFields.filter((f) => f.step === step);
  const isReview = step === REVIEW;

  // A field whose value is too short blocks "Next".
  const blocking = fields.find((f) => (values[f.key] ?? "").trim().length < (f.minLength ?? 0));

  function setValue(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setError(null);
  }

  async function start() {
    setStarting(true);
    try {
      const result = await submit(values);
      if (result.ok) onDone(result);
      else setError(result.output);
    } catch (err) {
      onError(err);
      setError("Could not reach the Pi");
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <header className="sheet-header">
          <ProcessIcon icon={icon} color={color} size={40} />
          <div>
            <h2>{title}</h2>
            <span className="muted">
              Step {stepIndex + 1} of {steps.length} · {step}
            </span>
          </div>
          <button className="close" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <div className="stepper">
          {steps.map((s, i) => (
            <span key={s} className={i < stepIndex ? "done" : i === stepIndex ? "current" : ""} />
          ))}
        </div>

        <div className="sheet-body">
          {!wizard ? (
            <p className="subtitle">Loading…</p>
          ) : isReview ? (
            <dl className="review">
              {visibleFields.map((f) => (
                <div key={`${f.key}-${f.step}`}>
                  <dt>{f.label}</dt>
                  <dd>{displayValue(f, values[f.key] ?? "")}</dd>
                </div>
              ))}
            </dl>
          ) : (
            fields.map((f, i) => (
              <div key={`${f.key}-${i}`} className="field">
                {f.type === "select" || f.type === "choice" || f.type === "file" ? <h3>{f.label}</h3> : null}
                <Field field={f} value={values[f.key] ?? ""} onChange={(v) => setValue(f.key, v)} onError={onError} />
              </div>
            ))
          )}
          {error && <p className="banner error-banner">{error}</p>}
        </div>

        <footer className="sheet-footer">
          <button className="btn" onClick={() => (stepIndex === 0 ? onClose() : setStepIndex(stepIndex - 1))}>
            {stepIndex === 0 ? "Cancel" : "Back"}
          </button>
          {isReview ? (
            <button className="btn primary" onClick={start} disabled={starting}>
              {starting ? "Starting…" : submitLabel}
            </button>
          ) : (
            <button
              className="btn primary"
              onClick={() => setStepIndex(stepIndex + 1)}
              disabled={!wizard || blocking !== undefined}
              title={blocking ? `${blocking.label} is required` : undefined}
            >
              Next
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
