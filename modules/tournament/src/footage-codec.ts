/**
 * The clip codec (D30 C: "A when possible, else B"): a clip the screens' browsers play (H.264,
 * VP8, VP9 or AV1) only has its index moved to the front so it starts streaming at once; any other
 * (H.265 from a phone or a capture tool, mostly) is converted to H.264 for the screens and the
 * upload kept as sent. When ffmpeg cannot read or convert it, the crew's queue warns instead.
 */
import { execFile } from "node:child_process";

export interface ClipProbe {
  /** ffprobe's format names, e.g. `mov,mp4,m4a,3gp,3g2,mj2` or `matroska,webm`. */
  container: string;
  video: string | null;
  audio: string | null;
}

export interface Codec {
  /** Null when the file cannot be read as a video. */
  probe(path: string): Promise<ClipProbe | null>;
  /** The same streams in an MP4 with its index first. */
  remux(input: string, output: string): Promise<void>;
  /** H.264 and AAC in an MP4 with its index first. */
  transcode(input: string, output: string): Promise<void>;
}

/** What browsers play in a `<video>` without a plugin. */
const PLAYABLE = new Set(["h264", "vp8", "vp9", "av1"]);

export type ClipPlan = "keep" | "remux" | "transcode" | "warn";

/** What the codec step does with a clip, from its probe. */
export function planFor(p: ClipProbe | null): ClipPlan {
  if (p === null || p.video === null) return "warn";
  const webm = p.container.includes("webm");
  if (PLAYABLE.has(p.video)) return webm ? "keep" : "remux";
  return "transcode";
}

/** A conversion of a long clip takes a while; past this it is given up and warned about. */
const RUN_MS = 15 * 60_000;

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: RUN_MS, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err === null) resolve(stdout);
      else reject(new Error(`${cmd} failed: ${err.message}`));
    });
  });
}

/** ffmpeg and ffprobe from the image (the tournament's Dockerfile installs them). */
export const ffmpeg: Codec = {
  async probe(path) {
    try {
      const out = await run("ffprobe", [
        "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path,
      ]); // prettier-ignore
      const j = JSON.parse(out) as {
        format?: { format_name?: string };
        streams?: { codec_type?: string; codec_name?: string }[];
      };
      const of = (t: string) => j.streams?.find((s) => s.codec_type === t)?.codec_name ?? null;
      return { container: j.format?.format_name ?? "", video: of("video"), audio: of("audio") };
    } catch {
      return null;
    }
  },
  async remux(input, output) {
    await run("ffmpeg", [
      "-v", "error", "-y", "-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy",
      "-movflags", "+faststart", "-f", "mp4", output,
    ]); // prettier-ignore
  },
  async transcode(input, output) {
    await run("ffmpeg", [
      "-v", "error", "-y", "-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264",
      "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart", "-f", "mp4", output,
    ]); // prettier-ignore
  },
};
