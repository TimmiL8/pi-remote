import { useState, type FormEvent } from "react";
import { login } from "../api";
import "./Login.css";

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await login(password);
      if (res.ok) onLogin();
      else setError(res.output);
    } catch {
      setError("Could not reach the Pi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app login">
      <h1>🍉 Pi Remote</h1>
      <form onSubmit={handleSubmit}>
        <input
          type="password"
          placeholder="Password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" disabled={busy || !password}>
          {busy ? "Checking…" : "Log in"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </main>
  );
}
