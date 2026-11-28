import path from "node:path";
import { resolveHomePath } from "../lib/files";
import { bashJob, lastMatch, type JobDefinition } from "./types";
import type { FieldOption, ProcessField } from "../../shared/types";

interface Kind {
  label: string;
  description: string;
  extensions: string[];
  startDir: string;
  /** Target id → { label, file extension } */
  targets: (FieldOption & { ext: string })[];
}

const KINDS: Record<string, Kind> = {
  video: {
    label: "Video",
    description: "MP4, MKV, MOV, WebM…",
    extensions: ["mp4", "mkv", "webm", "mov", "avi", "m4v", "flv", "wmv", "ts", "3gp"],
    startDir: "Videos",
    targets: [
      { value: "mp4", label: "MP4", description: "Plays everywhere", ext: "mp4" },
      { value: "small", label: "Smaller MP4", description: "720p, much smaller file", ext: "mp4" },
      { value: "webm", label: "WebM (AV1)", description: "Small, modern, for the web", ext: "webm" },
      { value: "gif", label: "GIF", description: "Animated, no sound", ext: "gif" },
      { value: "mp3", label: "MP3", description: "Just the audio", ext: "mp3" },
    ],
  },
  audio: {
    label: "Audio",
    description: "MP3, WAV, FLAC, OGG…",
    extensions: ["mp3", "wav", "flac", "ogg", "opus", "m4a", "aac", "wma"],
    startDir: "Music",
    targets: [
      { value: "mp3", label: "MP3", description: "Plays everywhere", ext: "mp3" },
      { value: "m4a", label: "M4A (AAC)", description: "Good for iPhone", ext: "m4a" },
      { value: "ogg", label: "OGG", description: "Open format", ext: "ogg" },
      { value: "flac", label: "FLAC", description: "Lossless", ext: "flac" },
      { value: "wav", label: "WAV", description: "Uncompressed", ext: "wav" },
    ],
  },
  image: {
    label: "Image",
    description: "JPG, PNG, WebP, HEIC…",
    extensions: ["jpg", "jpeg", "png", "webp", "avif", "heic", "heif", "gif", "bmp", "tif", "tiff"],
    startDir: "Pictures",
    targets: [
      { value: "jpg", label: "JPG", description: "Photos, plays everywhere", ext: "jpg" },
      { value: "png", label: "PNG", description: "Lossless, transparency", ext: "png" },
      { value: "webp", label: "WebP", description: "Small, for the web", ext: "webp" },
      { value: "avif", label: "AVIF", description: "Smallest, newest", ext: "avif" },
    ],
  },
  document: {
    label: "Document",
    description: "Word, Excel, PowerPoint, ODT…",
    extensions: ["docx", "doc", "odt", "rtf", "txt", "xlsx", "xls", "ods", "csv", "pptx", "ppt", "odp"],
    startDir: "Documents",
    targets: [
      { value: "pdf", label: "PDF", description: "Any document", ext: "pdf" },
      { value: "docx", label: "Word (.docx)", description: "Text documents only", ext: "docx" },
      { value: "odt", label: "OpenDocument (.odt)", description: "Text documents only", ext: "odt" },
      { value: "txt", label: "Plain text", description: "Text documents only", ext: "txt" },
    ],
  },
};

/** Documents that aren't text (spreadsheets, slides) can only become PDFs. */
const TEXT_DOCUMENTS = ["docx", "doc", "odt", "rtf", "txt"];

const RESIZE: FieldOption[] = [
  { value: "", label: "Original size" },
  { value: "3840", label: "4K", description: "Longest side 3840 px" },
  { value: "1920", label: "Full HD", description: "Longest side 1920 px" },
  { value: "1280", label: "Medium", description: "Longest side 1280 px" },
  { value: "800", label: "Small", description: "Longest side 800 px" },
];

// Values arrive as environment variables: $IN (input path), $OUT_BASE (output path without
// extension), $EXT, $KIND, $TARGET, $RESIZE. Prints DURATION / out_time_us for progress and
// OUTPUT / SIZE at the end. (No $-brace syntax in here: it would clash with JS.)
const SCRIPT = String.raw`
set -euo pipefail

out="$OUT_BASE.$EXT"; n=1
while [ -e "$out" ]; do out="$OUT_BASE ($n).$EXT"; n=$((n+1)); done
echo "Saving as $out"

# The graphics card's encoders are much faster than the CPU; fall back if they're missing.
encoders=$(ffmpeg -hide_banner -encoders 2>/dev/null || true)
if grep -q ' h264_nvenc ' <<<"$encoders"; then H264="-c:v h264_nvenc -preset p5 -cq"; else H264="-c:v libx264 -preset medium -crf"; fi
if grep -q ' av1_nvenc ' <<<"$encoders"; then AV1="-c:v av1_nvenc -preset p5 -cq 32"; else AV1="-c:v libvpx-vp9 -crf 34 -b:v 0 -row-mt 1 -cpu-used 4"; fi

# Runs ffmpeg with the given options, printing only progress lines (errors still show).
ff() {
  echo "DURATION $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$IN" | cut -d. -f1)"
  ffmpeg -hide_banner -loglevel error -nostdin -y -i "$IN" "$@" -progress pipe:1 -nostats "$out" \
    | grep --line-buffered '^out_time_us='
}

case "$KIND-$TARGET" in
  video-mp4)   ff $H264 23 -c:a aac -b:a 160k -movflags +faststart ;;
  video-small) ff -vf "scale=-2:'min(720,ih)'" $H264 30 -c:a aac -b:a 96k -movflags +faststart ;;
  video-webm)  ff $AV1 -c:a libopus -b:a 128k ;;
  video-gif)   ff -vf "fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" -loop 0 ;;
  *-mp3)       ff -vn -c:a libmp3lame -q:a 2 ;;
  audio-m4a)   ff -vn -c:a aac -b:a 192k ;;
  audio-ogg)   ff -vn -c:a libvorbis -q:a 6 ;;
  audio-flac)  ff -vn -c:a flac ;;
  audio-wav)   ff -vn -c:a pcm_s16le ;;
  image-*)
    if [ -n "$RESIZE" ]; then set -- -resize "$RESIZE"x"$RESIZE>"; else set --; fi
    magick "$IN[0]" -auto-orient "$@" -quality 88 "$out"
    ;;
  document-*)
    case "$TARGET" in
      docx) filter="docx:MS Word 2007 XML" ;;
      txt)  filter="txt:Text (encoded):UTF8" ;;
      *)    filter="$TARGET" ;;
    esac
    tmp=$(mktemp -d)
    # A separate profile, so it works even while LibreOffice is open on the PC.
    soffice -env:UserInstallation=file:///tmp/pi-remote-libreoffice --headless \
      --convert-to "$filter" --outdir "$tmp" "$IN"
    mv "$tmp"/* "$out"
    rmdir "$tmp"
    ;;
esac

echo "SIZE $(stat -c %s "$out") $(stat -c %s "$IN")"
echo "OUTPUT $out"
`;

const extensionOf = (file: string) => file.split(".").pop()?.toLowerCase() ?? "";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export const convert: JobDefinition = {
  id: "convert",
  name: "Convert",
  icon: "🔄",
  color: "#8e4ec6",
  description: "Video, audio, images and documents",

  async getFields() {
    const fields: ProcessField[] = [
      {
        key: "kind",
        label: "What are you converting?",
        step: "Type",
        type: "choice",
        options: Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label, description: k.description })),
      },
    ];
    for (const [kind, k] of Object.entries(KINDS)) {
      const showIf = { key: "kind", equals: [kind] };
      fields.push(
        { key: "file", label: "File", step: "File", type: "file", accept: k.extensions, startDir: k.startDir, minLength: 1, showIf },
        { key: "target", label: "Convert to", step: "Format", type: "choice", options: k.targets, minLength: 1, showIf },
      );
    }
    fields.push({ key: "resize", label: "Size", step: "Format", type: "choice", options: RESIZE, showIf: { key: "kind", equals: ["image"] } });
    return fields;
  },

  defaults: { kind: "video", file: "", target: "", resize: "" },

  validate(v) {
    const kind = KINDS[v.kind];
    if (!kind) return "Pick what you're converting.";
    if (!v.file || !resolveHomePath(v.file)) return "Pick a file.";
    if (!kind.extensions.includes(extensionOf(v.file))) return `That isn't a ${kind.label.toLowerCase()} file.`;
    if (!kind.targets.some((t) => t.value === v.target)) return "Pick a format to convert to.";
    if (v.kind === "document" && v.target !== "pdf" && !TEXT_DOCUMENTS.includes(extensionOf(v.file))) {
      return "Spreadsheets and presentations can only be converted to PDF.";
    }
    if (!RESIZE.some((r) => r.value === v.resize)) return "Pick a size.";
    return null;
  },

  title(v) {
    const target = KINDS[v.kind].targets.find((t) => t.value === v.target)!;
    return `${path.posix.basename(v.file)} → ${target.label}`;
  },

  buildCommand(v) {
    const input = resolveHomePath(v.file)!;
    const target = KINDS[v.kind].targets.find((t) => t.value === v.target)!;
    const base = input.slice(0, input.length - path.posix.extname(input).length);
    return bashJob(SCRIPT, {
      IN: input,
      OUT_BASE: target.ext === extensionOf(input) ? `${base} (converted)` : base,
      EXT: target.ext,
      KIND: v.kind,
      TARGET: v.target,
      RESIZE: v.resize,
    });
  },

  progress(lines) {
    const duration = Number(lastMatch(lines, /^DURATION (\d+)/)?.[1]);
    const done = Number(lastMatch(lines, /^out_time_us=(\d+)/)?.[1]) / 1e6;
    if (!duration || !Number.isFinite(done)) return { percent: null, text: "Converting…" };
    return {
      percent: Math.min(100, (done / duration) * 100),
      text: `${formatTime(done)} of ${formatTime(duration)}`,
    };
  },

  outputFile(lines) {
    return lastMatch(lines, /^OUTPUT (.+)$/)?.[1] ?? null;
  },

  headline(lines) {
    const size = lastMatch(lines, /^SIZE (\d+) (\d+)/);
    const name = this.outputFile!(lines)?.split("/").pop();
    return name ? `${name}${size ? ` · ${formatBytes(Number(size[1]))}` : ""}` : null;
  },

  result(lines) {
    const out = this.outputFile!(lines);
    const size = lastMatch(lines, /^SIZE (\d+) (\d+)/);
    if (!out) return [];
    const items = [
      { label: "File", value: out.split("/").pop()! },
      { label: "Saved in", value: path.posix.dirname(out).replace(/^\/home\/[^/]+/, "~") },
    ];
    if (size) items.push({ label: "Size", value: `${formatBytes(Number(size[1]))} (was ${formatBytes(Number(size[2]))})` });
    return items;
  },
};
