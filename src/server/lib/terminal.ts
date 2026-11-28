import fs from "node:fs";
import type { Server } from "node:http";
import { Client } from "ssh2";
import { WebSocketServer, type WebSocket } from "ws";
import { config } from "../config";
import { isAuthenticated } from "./auth";
import type { TerminalMessage } from "../../shared/types";

/** Opens an interactive SSH shell on the PC and connects it to the browser's WebSocket. */
function startSession(ws: WebSocket) {
  const ssh = new Client();
  // Keystrokes and resizes that arrive before the shell is ready.
  let pending: TerminalMessage[] = [];
  let send: (msg: TerminalMessage) => void = (msg) => pending.push(msg);

  ws.on("message", (raw) => {
    try {
      send(JSON.parse(raw.toString()) as TerminalMessage);
    } catch {
      // Ignore malformed messages.
    }
  });
  ws.on("close", () => ssh.end());

  ssh.on("ready", () => {
    const size = pending.findLast((m) => m.type === "resize");
    const window = size?.type === "resize" ? { cols: size.cols, rows: size.rows } : {};

    ssh.shell({ term: "xterm-256color", ...window }, (error, stream) => {
      if (error) {
        ws.close(1011, error.message);
        return;
      }

      send = (msg) => {
        if (msg.type === "input") stream.write(msg.data);
        else stream.setWindow(msg.rows, msg.cols, 0, 0);
      };
      pending.filter((m) => m.type === "input").forEach(send);
      pending = [];

      stream.on("data", (data: Buffer) => ws.send(data.toString("utf8")));
      stream.stderr.on("data", (data: Buffer) => ws.send(data.toString("utf8")));
      stream.on("close", () => ws.close());
    });
  });

  ssh.on("error", (error) => {
    ws.send(`\r\n\x1b[31mSSH error: ${error.message}\x1b[0m\r\n`);
    ws.close();
  });

  ssh.connect({
    host: config.pc.host,
    username: config.pc.user,
    privateKey: fs.readFileSync(config.pc.sshKey),
    readyTimeout: 5000,
  });
}

export function attachTerminal(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const sameOrigin = req.headers.origin === `http://${req.headers.host}`;
    if (req.url !== "/api/terminal" || !sameOrigin || !isAuthenticated(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, startSession);
  });
}
