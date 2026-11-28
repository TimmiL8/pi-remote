import { useEffect, useState } from "react";
import { scanNetwork, setDeviceLabel } from "../../../api";
import { formatAgo } from "../../../format";
import type { NetworkDevice } from "../../../../shared/types";

const KIND_ICONS: Record<NetworkDevice["kind"], string> = {
  pc: "🖥️",
  pi: "🍓",
  router: "📡",
  phone: "📱",
  computer: "💻",
  tv: "📺",
  other: "🔌",
};

const KIND_NAMES: Record<NetworkDevice["kind"], string> = {
  pc: "Your PC",
  pi: "This Raspberry Pi",
  router: "Router",
  phone: "Phone or tablet",
  computer: "Computer",
  tv: "TV / media",
  other: "Device",
};

/** Best name available: your label, the device's own name, then a guess from its type. */
function displayName(d: NetworkDevice): string {
  return d.label ?? d.name ?? KIND_NAMES[d.kind];
}

function describe(d: NetworkDevice): string {
  const parts = [d.ip];
  if (d.vendor) {
    // "ASUSTek COMPUTER INC." → "ASUSTek"
    const short = d.vendor.replace(/\b(Co|Ltd|Inc|Limited|Corporation|Corp|COMPUTER|Technologies|Electronics)\b\.?/gi, "");
    parts.push(short.replace(/[\s,.]+$/, "").replace(/\s{2,}/g, " ").trim() || d.vendor);
  }
  else if (/^.[26ae]/i.test(d.mac)) parts.push("Private address");
  return parts.join(" · ");
}

function DeviceRow({ device, onRename }: { device: NetworkDevice; onRename: (d: NetworkDevice) => void }) {
  return (
    <li>
      <button className="device" onClick={() => onRename(device)}>
        <span className={`device-icon ${device.online ? "" : "offline"}`}>{KIND_ICONS[device.kind]}</span>
        <span className="device-text">
          <strong>
            {displayName(device)}
            {device.isNew && <span className="new-badge">New</span>}
          </strong>
          <span className="muted">{describe(device)}</span>
        </span>
        <span className="muted device-seen">
          {device.online ? (
            <span className="online-text">
              <span className="dot online" />
              Online
            </span>
          ) : device.lastSeen ? (
            formatAgo(device.lastSeen)
          ) : (
            "Offline"
          )}
        </span>
      </button>
    </li>
  );
}

export default function Network({ onBack, onError }: { onBack: () => void; onError: (err: unknown) => void }) {
  const [devices, setDevices] = useState<NetworkDevice[] | null>(null);
  const [scanning, setScanning] = useState(false);

  async function scan() {
    setScanning(true);
    try {
      setDevices(await scanNetwork());
    } catch (err) {
      onError(err);
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    scan();
  }, []);

  async function rename(d: NetworkDevice) {
    const label = window.prompt(
      `Name for this device?\n\n${describe(d)}\nMAC ${d.mac}\n\nLeave empty to reset.`,
      d.label ?? d.name ?? "",
    );
    if (label === null) return;
    await setDeviceLabel(d.mac, label).catch(onError);
    setDevices((list) => list?.map((x) => (x.mac === d.mac ? { ...x, label: label.trim() || null } : x)) ?? null);
  }

  const online = devices?.filter((d) => d.online) ?? [];
  const offline = devices?.filter((d) => !d.online) ?? [];
  const fresh = devices?.filter((d) => d.isNew).length ?? 0;

  return (
    <div className="network">
      <button className="back" onClick={onBack}>‹ Processes</button>
      <h2 className="tool-title">📡 Wi-Fi devices</h2>

      <div className="network-summary">
        <span>
          <strong>{online.length}</strong> online{fresh > 0 && <> · <strong>{fresh}</strong> new today</>}
        </span>
        <button className="btn small" onClick={scan} disabled={scanning}>
          {scanning ? "Scanning…" : "↻ Scan"}
        </button>
      </div>

      {!devices ? (
        <p className="subtitle">Scanning your network… (takes a few seconds)</p>
      ) : (
        <>
          <ul className="device-list">
            {online.map((d) => (
              <DeviceRow key={d.mac} device={d} onRename={rename} />
            ))}
          </ul>
          {offline.length > 0 && (
            <>
              <h3 className="section-title">Seen this week</h3>
              <ul className="device-list">
                {offline.map((d) => (
                  <DeviceRow key={d.mac} device={d} onRename={rename} />
                ))}
              </ul>
            </>
          )}
          <p className="muted hw-note">
            Tap a device to name it. Sleeping phones often don't answer, so they may show as offline.
          </p>
        </>
      )}
    </div>
  );
}
