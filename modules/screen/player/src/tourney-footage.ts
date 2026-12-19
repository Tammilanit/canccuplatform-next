/**
 * The people's approved photo or clip behind the tournament's scoring phase (#951; compose's
 * `footage`): drawn by the player, since a template may hold no `video`. A clip plays muted unless
 * the crew allowed low sound for it and this screen is the zone's sound device; it loops within
 * its slot, and the next read (the feed's `changes_at`) takes it away after about 30 s.
 */
import type { MediaOptions } from "./media.js";

const OWN = /^\/api\/tournament\/footage\/[A-Za-z0-9_-]+\/file$/;

export function drawFootage(view: Record<string, unknown>, o: MediaOptions): HTMLElement | null {
  const f = view.footage as
    { kind?: unknown; url?: unknown; muted?: unknown; volume?: unknown } | null | undefined;
  if (typeof f?.url !== "string" || !OWN.test(f.url)) return null;
  const box = document.createElement("div");
  box.className = "lanstage-widget__footage";
  box.setAttribute("aria-hidden", "true");
  if (f.kind === "photo") {
    const img = document.createElement("img");
    img.className = "lanstage-widget__footage-media";
    img.alt = "";
    img.src = f.url;
    box.append(img);
    return box;
  }
  if (f.kind !== "clip") return null;
  const video = document.createElement("video");
  video.className = "lanstage-widget__footage-media";
  // Autoplay with sound needs a gesture a kiosk never makes, and only the sound device may sound.
  video.muted = f.muted !== false || !o.sound;
  video.volume = typeof f.volume === "number" ? Math.max(0, Math.min(1, f.volume)) : 0;
  video.autoplay = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = f.url;
  box.append(video);
  return box;
}
