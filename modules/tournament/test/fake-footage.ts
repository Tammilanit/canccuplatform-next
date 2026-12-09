/**
 * Stand-ins for ffmpeg and the link fetcher: the host has neither ffmpeg nor the internet. A clip
 * whose bytes say "HEVC" probes as H.265, one saying "BROKEN" as unreadable, any other as H.264.
 */
import { copyFile, readFile, writeFile } from "node:fs/promises";
import type { Codec } from "../src/footage-codec.js";
import type { FetchLink } from "../src/footage-links.js";

export class FakeCodec implements Codec {
  readonly calls: string[] = [];
  /** Set to make every ffmpeg run fail, as a missing ffmpeg does. */
  broken = false;

  async probe(path: string) {
    this.calls.push("probe");
    const bytes = await readFile(path);
    if (this.broken || bytes.includes("BROKEN")) return null;
    return {
      container: bytes.includes("webm") ? "webm" : "mp4",
      video: bytes.includes("HEVC") ? "hevc" : "h264",
      audio: "aac",
    };
  }

  async remux(input: string, output: string) {
    this.calls.push("remux");
    if (this.broken) throw new Error("no ffmpeg");
    await copyFile(input, output);
  }

  async transcode(_input: string, output: string) {
    this.calls.push("transcode");
    if (this.broken) throw new Error("no ffmpeg");
    await writeFile(output, Buffer.from("H264 from the transcode, a little longer than before"));
  }
}

/** URL → what the host answers; a URL not listed fails as an expired link does. */
export function fakeFetcher(answers: Map<string, { type: string; body: Buffer }>): FetchLink {
  return async (url, o) => {
    const a = answers.get(url);
    if (a === undefined) return { failed: "not_found" };
    if (a.body.length > o.maxBytes) return { failed: "too_large" };
    await writeFile(o.to, a.body);
    return { type: a.type, bytes: a.body.length };
  };
}
