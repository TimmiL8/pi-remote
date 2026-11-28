import { runOnPcBinary } from "./ssh";

// Spectacle (KDE's screenshot tool) saves all screens to a temp file, then ImageMagick
// shrinks it to a phone-friendly JPEG and prints it, so it travels back over SSH.
const command = (maxSize: number) => `
f=$(mktemp --suffix=.png)
err=$(WAYLAND_DISPLAY=wayland-0 spectacle --background --nonotify --fullscreen --output "$f" 2>&1)
if [ -s "$f" ]; then
  magick "$f" -resize "${maxSize}x${maxSize}>" -quality 80 jpg:-
else
  echo "\${err:-spectacle saved an empty file}" >&2
fi
rm -f "$f"
`;

/** `maxSize`: longest side in pixels; smaller is faster for the assistant's vision model. */
export function takeScreenshot(maxSize = 2560) {
  return runOnPcBinary(command(maxSize));
}
