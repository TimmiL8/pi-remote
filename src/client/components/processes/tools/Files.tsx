import { useState } from "react";
import FileBrowser, { downloadUrl, fileIcon } from "./FileBrowser";
import { formatAgo, formatBytes } from "../../../format";
import type { FileEntry } from "../../../../shared/types";

/** Extensions the Convert task understands, by kind. */
const CONVERTIBLE: Record<string, string[]> = {
  video: ["mp4", "mkv", "webm", "mov", "avi", "m4v", "flv", "wmv", "ts", "3gp"],
  audio: ["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac", "wma"],
  image: ["jpg", "jpeg", "png", "webp", "avif", "heic", "heif", "gif", "bmp", "tif", "tiff"],
  document: ["docx", "doc", "odt", "rtf", "txt", "xlsx", "xls", "ods", "csv", "pptx", "ppt", "odp"],
};

function convertKind(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return Object.entries(CONVERTIBLE).find(([, exts]) => exts.includes(ext))?.[0] ?? null;
}

interface Props {
  onBack: () => void;
  /** Opens the Convert wizard with this file already chosen. */
  onConvert: (values: Record<string, string>) => void;
  onError: (err: unknown) => void;
}

export default function Files({ onBack, onConvert, onError }: Props) {
  const [chosen, setChosen] = useState<{ path: string; entry: FileEntry } | null>(null);
  const kind = chosen ? convertKind(chosen.entry.name) : null;

  return (
    <div className="files">
      <button className="back" onClick={onBack}>‹ Processes</button>
      <h2 className="tool-title">📁 Files</h2>
      <p className="muted hw-note">Your PC's folders. Upload from your phone, or tap a file to save it to your phone.</p>

      <FileBrowser startDir="Downloads" selected={chosen?.path} onFile={(path, entry) => setChosen({ path, entry })} onError={onError} />

      {chosen && (
        <div className="sheet-backdrop" onClick={() => setChosen(null)}>
          <div className="sheet file-actions" onClick={(e) => e.stopPropagation()}>
            <div className="file-actions-head">
              <span className="file-icon big">{fileIcon(chosen.entry.name)}</span>
              <div>
                <strong>{chosen.entry.name}</strong>
                <span className="muted">
                  {formatBytes(chosen.entry.size)} · {formatAgo(chosen.entry.modified)}
                </span>
              </div>
            </div>
            <a className="btn primary big link-button" href={downloadUrl(chosen.path)} download={chosen.entry.name}>
              📲 Save to phone
            </a>
            {kind && (
              <button
                className="btn big"
                onClick={() => {
                  setChosen(null);
                  onConvert({ kind, file: chosen.path });
                }}
              >
                🔄 Convert…
              </button>
            )}
            {chosen.entry.size > 20 * 1024 * 1024 && (
              <p className="muted hw-note">
                Big file: until the Pi is on a cable, this can take a while (about {Math.ceil(chosen.entry.size / 40000 / 60)} min).
              </p>
            )}
            <button className="btn subtle" onClick={() => setChosen(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
