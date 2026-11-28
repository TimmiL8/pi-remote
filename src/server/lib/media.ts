import { runOnPc } from "./ssh";
import type { MediaAction, MediaState, NowPlaying } from "../../shared/types";

const SINK = "@DEFAULT_AUDIO_SINK@";

// Fields separated by tabs, so titles with spaces or "|" don't break parsing.
const FORMAT = ["status", "playerName", "artist", "title", "mpris:artUrl", "position", "mpris:length"]
  .map((field) => `{{${field}}}`)
  .join("\t");

function parseNowPlaying(line: string): NowPlaying | null {
  const [status, player, artist, title, artUrl, position, length] = line.split("\t");
  if (!status || !player) return null;
  return {
    status: status as NowPlaying["status"],
    player,
    artist: artist ?? "",
    title: title ?? "",
    artUrl: artUrl?.startsWith("http") ? artUrl : null,
    // playerctl reports microseconds.
    positionSec: Math.round(Number(position) / 1e6) || 0,
    lengthSec: Math.round(Number(length) / 1e6) || 0,
  };
}

/** Parses e.g. "Volume: 0.45 [MUTED]". */
function parseVolume(line: string): MediaState["volume"] {
  const match = line.match(/Volume:\s*([\d.]+)/);
  if (!match) return null;
  return { percent: Math.round(Number(match[1]) * 100), muted: line.includes("[MUTED]") };
}

/** Gets what's playing and the volume in a single SSH call. */
export async function getMediaState(): Promise<MediaState> {
  const result = await runOnPc(
    `playerctl metadata --format '${FORMAT}' 2>/dev/null || echo; wpctl get-volume ${SINK}`,
  );
  const lines = result.output.split("\n");
  const playerLine = lines.find((l) => l.includes("\t")) ?? "";
  const volumeLine = lines.find((l) => l.startsWith("Volume:")) ?? "";
  return { nowPlaying: parseNowPlaying(playerLine), volume: parseVolume(volumeLine) };
}

const ACTION_COMMANDS: Record<MediaAction, string> = {
  "play-pause": "playerctl play-pause",
  next: "playerctl next",
  previous: "playerctl previous",
  mute: `wpctl set-mute ${SINK} toggle`,
};

export function isMediaAction(value: string): value is MediaAction {
  return value in ACTION_COMMANDS;
}

export function runMediaAction(action: MediaAction) {
  return runOnPc(ACTION_COMMANDS[action]);
}

export function setVolume(percent: number) {
  const level = Math.min(100, Math.max(0, Math.round(percent))) / 100;
  return runOnPc(`wpctl set-volume ${SINK} ${level}`);
}
