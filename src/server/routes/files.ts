import { Router } from "express";
import { listFolder, resolveHomePath, safeFileName, toHomeRelative } from "../lib/files";
import { runOnPc, streamOnPc } from "../lib/ssh";
import { shellQuote } from "../lib/units";

export const fileRoutes = Router();

fileRoutes.get("/", async (req, res) => {
  const listing = await listFolder(String(req.query.path ?? ""));
  if (!listing) {
    res.status(404).json({ ok: false, output: "Folder not found" });
    return;
  }
  res.json(listing);
});

/** Streams a file from the PC to the phone. */
fileRoutes.get("/download", async (req, res) => {
  const file = resolveHomePath(String(req.query.path ?? ""));
  if (!file) {
    res.status(400).json({ ok: false, output: "Bad path" });
    return;
  }

  // Check it exists first, so a missing file gets a proper error instead of an empty download.
  const exists = await runOnPc(`test -f ${shellQuote(file)}`);
  if (!exists.ok) {
    res.status(404).json({ ok: false, output: "File not found" });
    return;
  }

  const channel = await streamOnPc(`cat ${shellQuote(file)}`);
  channel.end(); // Nothing to send to `cat`.
  const name = file.split("/").pop() ?? "file";
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  channel.pipe(res);
  req.on("close", () => channel.close());
});

/**
 * Receives a file from the phone (raw request body) and writes it on the PC.
 * Writes to a temporary name first, and never overwrites: "photo.jpg" becomes "photo (1).jpg".
 */
fileRoutes.post("/upload", async (req, res) => {
  const dir = resolveHomePath(String(req.query.dir ?? "Downloads"));
  const name = safeFileName(String(req.query.name ?? "file"));
  if (!dir) {
    res.status(400).json({ ok: false, output: "Bad folder" });
    return;
  }

  const script = `
    set -e
    dir=${shellQuote(dir)}; name=${shellQuote(name)}
    mkdir -p "$dir"
    tmp="$dir/.$name.part"
    cat > "$tmp"
    base="\${name%.*}"; ext="\${name##*.}"; [ "$base" = "$name" ] && ext="" || ext=".$ext"
    target="$dir/$name"; n=1
    while [ -e "$target" ]; do target="$dir/$base ($n)$ext"; n=$((n+1)); done
    mv "$tmp" "$target"
    echo "$target"`;

  const channel = await streamOnPc(script);
  let output = "";
  let errors = "";
  let code: number | null = null;
  channel.on("data", (d: Buffer) => (output += d));
  channel.stderr.on("data", (d: Buffer) => (errors += d));
  channel.on("exit", (exitCode: number | null) => (code = exitCode));
  req.pipe(channel);
  channel.on("close", () => {
    const saved = toHomeRelative(output.trim());
    if (code === 0 && saved) res.json({ ok: true, output: saved });
    else res.status(500).json({ ok: false, output: errors.trim() || "Upload failed" });
  });
});
