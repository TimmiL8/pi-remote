import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { getSession, LoggedOutError, logout } from "./api";
import Assistant from "./components/Assistant";
import Login from "./components/Login";
import Media from "./components/Media";
import Processes from "./components/processes/Processes";
import Screen from "./components/Screen";
import Shortcuts from "./components/Shortcuts";
import StatusBar from "./components/StatusBar";
import TabIcon from "./components/TabIcon";
import "./App.css";

// The terminal library is big, so only load it when the Console tab is opened.
const Terminal = lazy(() => import("./components/Terminal"));

const TABS = [
  { id: "shortcuts", label: "Shortcuts" },
  { id: "assistant", label: "Assistant" },
  { id: "media", label: "Media" },
  { id: "screen", label: "Screen" },
  { id: "processes", label: "Processes" },
  { id: "console", label: "Console" },
] as const;

type Tab = (typeof TABS)[number]["id"];

export default function App() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("shortcuts");

  useEffect(() => {
    getSession()
      .then((s) => setLoggedIn(s.loggedIn))
      .catch(() => setLoggedIn(false));
  }, []);

  // Any child can call this when an API call says the session expired.
  const handleError = useCallback((err: unknown) => {
    if (err instanceof LoggedOutError) setLoggedIn(false);
  }, []);

  async function handleLogout() {
    await logout();
    setLoggedIn(false);
  }

  if (loggedIn === null) return null;
  if (!loggedIn) return <Login onLogin={() => setLoggedIn(true)} />;

  return (
    <main className="app">
      <header className="header">
        <h1>🍉 Pi Remote</h1>
        <button className="link" onClick={handleLogout}>Log out</button>
      </header>

      <StatusBar onError={handleError} />

      {tab === "shortcuts" && <Shortcuts onError={handleError} />}
      {tab === "assistant" && <Assistant onError={handleError} />}
      {tab === "media" && <Media onError={handleError} />}
      {tab === "screen" && <Screen onError={handleError} />}
      {tab === "processes" && <Processes onError={handleError} />}
      {tab === "console" && (
        <Suspense fallback={<p className="subtitle">Loading console…</p>}>
          <Terminal />
        </Suspense>
      )}

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
            <TabIcon name={t.id} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
