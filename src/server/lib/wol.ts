import dgram from "node:dgram";
import { config } from "../config";
import type { RunResult } from "../../shared/types";

/**
 * Sends a Wake-on-LAN "magic packet": 6 bytes of 0xFF followed by
 * the PC's MAC address repeated 16 times.
 */
export function wakePc(): Promise<RunResult> {
  const mac = Buffer.from(config.pc.mac.replace(/[:-]/g, ""), "hex");
  const packet = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(mac)]);

  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 9, config.wolBroadcast, (error) => {
        socket.close();
        resolve(
          error
            ? { ok: false, output: error.message }
            : { ok: true, output: "Wake-up packet sent. The PC should start in a few seconds." },
        );
      });
    });
  });
}
