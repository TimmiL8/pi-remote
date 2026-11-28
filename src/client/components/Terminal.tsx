import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { TerminalMessage } from "../../shared/types";
import "./Terminal.css";

// Keys that are hard or impossible to type on a phone keyboard.
const EXTRA_KEYS: { label: string; data: string }[] = [
  { label: "Esc", data: "\x1b" },
  { label: "Tab", data: "\t" },
  { label: "Ctrl+C", data: "\x03" },
  { label: "Ctrl+D", data: "\x04" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "←", data: "\x1b[D" },
  { label: "→", data: "\x1b[C" },
];

export default function Terminal() {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const [connected, setConnected] = useState(false);
  // Changing this key reconnects.
  const [session, setSession] = useState(0);

  useEffect(() => {
    const term = new XTerm({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "ui-monospace, Menlo, Consolas, monospace",
      theme: { background: "#0d0f14" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current!);
    fit.fit();
    termRef.current = term;

    const protocol = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${protocol}://${location.host}/api/terminal`);
    wsRef.current = ws;
    const send = (msg: TerminalMessage) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    };

    ws.onopen = () => {
      setConnected(true);
      send({ type: "resize", cols: term.cols, rows: term.rows });
      term.focus();
    };
    ws.onmessage = (e) => term.write(e.data);
    ws.onclose = () => {
      setConnected(false);
      term.write("\r\n\x1b[33m[Disconnected]\x1b[0m\r\n");
    };

    const input = term.onData((data) => send({ type: "input", data }));
    const resize = term.onResize(({ cols, rows }) => send({ type: "resize", cols, rows }));

    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(containerRef.current!);

    return () => {
      observer.disconnect();
      input.dispose();
      resize.dispose();
      ws.close();
      term.dispose();
    };
  }, [session]);

  function sendKey(data: string) {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "input", data } satisfies TerminalMessage));
    }
    termRef.current?.focus();
  }

  return (
    <section className="console">
      <div className="terminal" ref={containerRef} />
      <div className="extra-keys">
        {EXTRA_KEYS.map((k) => (
          <button key={k.label} onClick={() => sendKey(k.data)} disabled={!connected}>
            {k.label}
          </button>
        ))}
        {!connected && (
          <button className="reconnect" onClick={() => setSession((n) => n + 1)}>
            Reconnect
          </button>
        )}
      </div>
    </section>
  );
}
