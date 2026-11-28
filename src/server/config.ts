import os from "node:os";
import path from "node:path";

// All settings in one place. On the Pi they come from the systemd service
// and /etc/pi-remote.env; in dev, from the .env file in the project root.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set (see .env.example)`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 8080),

  auth: {
    password: required("APP_PASSWORD"),
    sessionSecret: required("SESSION_SECRET"),
    sessionDays: 30,
  },

  pc: {
    host: process.env.PC_HOST ?? "192.168.1.55",
    user: process.env.PC_USER ?? "tima",
    home: process.env.PC_HOME ?? "/home/tima",
    mac: process.env.PC_MAC ?? "c8:7f:54:07:9c:bb",
    sshKey: process.env.SSH_KEY ?? path.join(os.homedir(), ".ssh", "id_ed25519"),
  },

  /** Where the Pi keeps the last values used in each process wizard. */
  processValuesFile: path.join(os.homedir(), ".config", "pi-remote", "process-values.json"),

  wolBroadcast: process.env.WOL_BROADCAST ?? "192.168.1.255",

  /** Shortcuts made on the site. */
  customShortcutsFile: path.join(os.homedir(), ".config", "pi-remote", "custom-shortcuts.json"),

  /**
   * The Assistant's models, served by Ollama. Any Ollama model with tool calling works.
   * pi: small and always there. pc: big, on the PC's GPU, reached through the SSH tunnel in
   * scripts/pc-ollama-tunnel.service, so only while the PC is on.
   */
  assistant: {
    pi: {
      url: process.env.OLLAMA_URL ?? "http://127.0.0.1:11434",
      model: process.env.OLLAMA_MODEL ?? "qwen3:4b-instruct-2507-q4_K_M",
    },
    pc: {
      url: process.env.PC_OLLAMA_URL ?? "http://127.0.0.1:11436",
      model: process.env.PC_OLLAMA_MODEL ?? "qwen3:14b",
      /** Looks at screenshots ("what's on my screen?"). */
      visionModel: process.env.PC_OLLAMA_VISION_MODEL ?? "qwen3-vl:8b",
    },
  },
};
