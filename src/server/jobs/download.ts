import { bashJob, lastMatch, type JobDefinition } from "./types";
import type { FieldOption } from "../../shared/types";

const QUALITIES: FieldOption[] = [
  { value: "best", label: "Best", description: "Highest quality available" },
  { value: "1080", label: "1080p", description: "Full HD" },
  { value: "720", label: "720p", description: "Smaller file" },
  { value: "audio", label: "Audio (MP3)", description: "Just the sound" },
];

const FOLDERS: FieldOption[] = [
  { value: "Downloads", label: "Downloads" },
  { value: "Videos", label: "Videos" },
  { value: "Music", label: "Music" },
];

// Values arrive as environment variables ($URL, $QUALITY, $FOLDER), so nothing typed on the
// phone is ever pasted into the script itself. yt-dlp is installed on first use and kept
// fresh, since sites like YouTube change often and old versions stop working.
const SCRIPT = String.raw`
set -euo pipefail
BIN="$HOME/.local/bin/yt-dlp"
mkdir -p "$HOME/.local/bin"
if [ ! -x "$BIN" ]; then
  echo "Installing yt-dlp…"
  curl -fsSL -o "$BIN" https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux
  chmod +x "$BIN"
elif [ -n "$(find "$BIN" -mtime +7)" ]; then
  echo "Updating yt-dlp…"
  "$BIN" -U || true
  touch "$BIN"
fi

# Format options go into "$@" (bash arrays would need $-brace syntax, which clashes with JS).
case "$QUALITY" in
  audio) set -- -x --audio-format mp3 --audio-quality 0 ;;
  best)  set -- -f "bv*+ba/b" --merge-output-format mp4 ;;
  *)     set -- -f "bv*[height<=$QUALITY]+ba/b[height<=$QUALITY]" --merge-output-format mp4 ;;
esac

# yt-dlp writes the final file's path to a temp file; it's printed as OUTPUT at the end.
saved=$(mktemp)
"$BIN" --newline --no-colors --no-playlist \
  -P "$HOME/$FOLDER" -o "%(title).150B.%(ext)s" \
  "$@" \
  --print-to-file after_move:filepath "$saved" \
  "$URL"
echo "OUTPUT $(tail -1 "$saved")"
rm -f "$saved"
`;

export const download: JobDefinition = {
  id: "download",
  name: "Download video",
  icon: "⬇️",
  color: "#e5484d",
  description: "YouTube, TikTok, Instagram, X, Reddit and 1000+ sites",

  async getFields() {
    return [
      {
        key: "url",
        label: "Link",
        step: "Link",
        type: "text",
        placeholder: "https://…",
        minLength: 8,
        help: "Paste a link to a video. Playlists download only the one video.",
      },
      { key: "quality", label: "Quality", step: "Options", type: "choice", options: QUALITIES },
      { key: "folder", label: "Save to", step: "Options", type: "choice", options: FOLDERS },
    ];
  },

  defaults: { url: "", quality: "1080", folder: "Downloads" },

  validate(v) {
    if (!/^https?:\/\/\S+$/.test(v.url.trim())) return "That doesn't look like a link.";
    if (!QUALITIES.some((q) => q.value === v.quality)) return "Pick a quality.";
    if (!FOLDERS.some((f) => f.value === v.folder)) return "Pick a folder.";
    return null;
  },

  title(v) {
    try {
      const url = new URL(v.url);
      return `${url.hostname.replace(/^www\./, "")}${url.pathname}`.slice(0, 60);
    } catch {
      return v.url.slice(0, 60);
    }
  },

  buildCommand(v) {
    return bashJob(SCRIPT, { URL: v.url.trim(), QUALITY: v.quality, FOLDER: v.folder });
  },

  progress(lines) {
    const last = lines.at(-1) ?? "";
    if (last.startsWith("[Merger]")) return { percent: null, text: "Joining video and audio…" };
    if (last.startsWith("[ExtractAudio]")) return { percent: null, text: "Converting to MP3…" };
    if (/^(Installing|Updating) yt-dlp/.test(last)) return { percent: null, text: last };

    // "[download]  42.3% of ~ 120.50MiB at    5.20MiB/s ETA 00:21"
    const m = lastMatch(lines, /\[download\]\s+([\d.]+)% of\s+~?\s*(\S+)(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/);
    if (!m) return { percent: null, text: "Getting video info…" };
    const parts = [m[2], m[3], m[4] && m[4] !== "Unknown" ? `${m[4]} left` : null].filter(Boolean);
    return { percent: Number(m[1]), text: parts.join(" · ") };
  },

  outputFile(lines) {
    return lastMatch(lines, /^OUTPUT (.+)$/)?.[1] ?? null;
  },

  headline(lines) {
    return this.outputFile!(lines)?.split("/").pop() ?? null;
  },

  result(lines, v) {
    const file = this.outputFile!(lines);
    const error = lastMatch(lines, /^ERROR: (.+)$/)?.[1];
    if (error) return [{ label: "Error", value: error }];
    return file
      ? [
          { label: "File", value: file.split("/").pop()! },
          { label: "Saved in", value: `~/${v.folder}` },
        ]
      : [];
  },
};
