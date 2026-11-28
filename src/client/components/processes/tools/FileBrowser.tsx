import { useEffect, useRef, useState } from "react";
import { downloadUrl, listFiles, uploadFile } from "../../../api";
import { formatAgo, formatBytes } from "../../../format";
import type { FileEntry, FolderListing } from "../../../../shared/types";

const PLACES = [
  { path: "", label: "Home" },
  { path: "Downloads", label: "Downloads" },
  { path: "Documents", label: "Documents" },
  { path: "Pictures", label: "Pictures" },
  { path: "Videos", label: "Videos" },
  { path: "Music", label: "Music" },
  { path: "Desktop", label: "Desktop" },
];

const ICONS: [RegExp, string][] = [
  [/\.(mp4|mkv|webm|mov|avi|m4v|flv|wmv|ts|3gp)$/i, "🎬"],
  [/\.(mp3|wav|flac|ogg|opus|m4a|aac|wma)$/i, "🎵"],
  [/\.(jpe?g|png|webp|avif|heic|heif|gif|bmp|tiff?|svg)$/i, "🖼️"],
  [/\.(pdf)$/i, "📕"],
  [/\.(docx?|odt|rtf|txt|md)$/i, "📄"],
  [/\.(xlsx?|ods|csv)$/i, "📊"],
  [/\.(pptx?|odp)$/i, "📽️"],
  [/\.(zip|tar|gz|xz|7z|rar|zst)$/i, "🗜️"],
];

const fileIcon = (name: string) => ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? "📎";
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const extension = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

interface Props {
  startDir?: string;
  /** Only show files with these extensions (folders always show). */
  accept?: string[];
  /** Highlights this file as chosen. */
  selected?: string;
  /** Called when a file is tapped. */
  onFile: (path: string, entry: FileEntry) => void;
  onError: (err: unknown) => void;
}

export default function FileBrowser({ startDir = "Downloads", accept, selected, onFile, onError }: Props) {
  const [dir, setDir] = useState(startDir);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ name: string; progress: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = (path: string) => {
    setError(null);
    listFiles(path)
      .then((l) => {
        setListing(l);
        setDir(l.path);
      })
      .catch((err) => {
        onError(err);
        setError("Couldn't open that folder.");
      });
  };

  useEffect(() => {
    load(startDir);
  }, [startDir]);

  async function handleUpload(file: File) {
    setUpload({ name: file.name, progress: 0 });
    try {
      const saved = await uploadFile(file, dir, (progress) => setUpload({ name: file.name, progress }));
      load(dir);
      const name = saved.split("/").pop()!;
      onFile(saved, { name, type: "file", size: file.size, modified: Date.now() / 1000 });
    } catch (err) {
      onError(err);
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUpload(null);
    }
  }

  const parts = dir ? dir.split("/") : [];
  const entries = listing?.entries ?? [];
  const visible = entries.filter((e) => e.type === "dir" || !accept || accept.includes(extension(e.name)));
  const hidden = entries.length - visible.length;

  return (
    <div className="file-browser">
      <div className="places">
        {PLACES.map((p) => (
          <button key={p.label} className={dir === p.path ? "active" : ""} onClick={() => load(p.path)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="crumbs">
        <button onClick={() => load("")}>~</button>
        {parts.map((part, i) => (
          <span key={i}>
            <span className="muted"> / </span>
            <button onClick={() => load(parts.slice(0, i + 1).join("/"))}>{part}</button>
          </span>
        ))}
      </div>

      <button className="upload-here" onClick={() => inputRef.current?.click()} disabled={upload !== null}>
        {upload ? `Uploading ${upload.name}… ${Math.round(upload.progress * 100)}%` : "⬆ Upload from phone to this folder"}
      </button>
      {upload && (
        <div className="progress-track">
          <div style={{ width: `${upload.progress * 100}%` }} />
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) handleUpload(file);
        }}
      />

      {error && <p className="banner error-banner">{error}</p>}

      <ul className="file-list">
        {parts.length > 0 && (
          <li>
            <button onClick={() => load(parts.slice(0, -1).join("/"))}>
              <span className="file-icon">↩</span>
              <span className="file-name">Up</span>
            </button>
          </li>
        )}
        {!listing && <li className="muted file-empty">Loading…</li>}
        {listing && visible.length === 0 && <li className="muted file-empty">Nothing here.</li>}
        {visible.map((e) => {
          const path = join(dir, e.name);
          return (
            <li key={e.name}>
              <button
                className={selected === path ? "selected" : ""}
                onClick={() => (e.type === "dir" ? load(path) : onFile(path, e))}
              >
                <span className="file-icon">{e.type === "dir" ? "📁" : fileIcon(e.name)}</span>
                <span className="file-name">{e.name}</span>
                <span className="file-meta muted">
                  {e.type === "dir" ? "›" : `${formatBytes(e.size)} · ${formatAgo(e.modified)}`}
                </span>
              </button>
            </li>
          );
        })}
        {hidden > 0 && <li className="muted file-empty">{hidden} other file{hidden === 1 ? "" : "s"} hidden</li>}
      </ul>
    </div>
  );
}

export { downloadUrl, fileIcon };
