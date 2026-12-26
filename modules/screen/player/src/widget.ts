/**
 * One widget on the screen: its stable classes (contracts/theming.md, Stable classes and custom
 * properties) around its template drawn from the view-model, and the parts that tick on the device
 * between pushes: the clock's fields and the time left to a `<time datetime>`.
 */
import { markAsOf } from "./as-of.js";
import { embedWidget } from "@lanstage/ui";
import type { EmbedOptions } from "@lanstage/ui";
import { currentItem, drawMedia } from "./media.js";
import { skipVideo, videoItem, videoPosition } from "./story-video.js";
import type { MediaOptions } from "./media.js";
import { ASIDE_QR, CARD_URL, announceView } from "./announce-template.js";
import { withPlayers, withWho } from "./playing-people.js";
import { withGameArt } from "./game-art.js";
import { markArt } from "./art-fit.js";
import { templateFor } from "./templates.js";
import { renderTree } from "./tree.js";
import { setGlide } from "./glide.js";
import { drawFootage } from "./tourney-footage.js";
import { clockText, dateText } from "./frames.js";
import { say } from "./words.js";

export type View = Record<string, unknown>;

/** The hot game's avatars (#1265, frame r6-01). */
const HOT_AVATARS = 5;

/**
 * The `embed` widget is theming's, drawn only by the platform's own component (plan L4):
 * `embedWidget()` escapes every value and frames only sandbox paths. Its markup is parsed here
 * because it is the component's, never a theme's template or data (those go through the tree).
 * An embed cannot be trusted to honour reduced motion, so then the frame is left out (ui.css hides
 * it; the screen's stylesheet may not use `!important`, so no theme CSS could be kept from undoing it).
 */
function drawEmbed(view: View, reducedMotion: boolean): HTMLElement {
  const options: EmbedOptions = {};
  if (typeof view.frame_url === "string" && !reducedMotion) options.frameUrl = view.frame_url;
  if (typeof view.logo_url === "string") options.logoUrl = view.logo_url;
  const holder = document.createElement("template");
  holder.innerHTML = embedWidget(options).toString();
  const el = holder.content.firstElementChild;
  return el instanceof HTMLElement ? el : document.createElement("div");
}

export function drawWidget(
  type: string,
  template: string | null,
  view: View,
  themeTemplates: unknown,
  media: MediaOptions = { sound: false, nowMs: Date.now() },
): HTMLElement {
  view = withGameArt(type, view);
  const el =
    type === "embed"
      ? drawEmbed(view, media.reducedMotion === true)
      : document.createElement("div");
  el.className = `lanstage-widget lanstage-widget--${type}`;
  if (view.empty === true) el.classList.add("lanstage-is-empty");
  if (view.stale === true) el.classList.add("lanstage-is-stale");
  if (type === "playlist") {
    const item = currentItem(view, media.nowMs);
    const shown = item === null ? null : drawMedia(item, media);
    if (shown !== null) el.append(shown);
  } else if (type === "video") {
    el.append(...drawStoryVideo(view, media));
  } else if (type !== "embed") {
    const shown = type === "announcement" ? announceView(view) : view;
    el.append(...renderTree(templateFor(type, template, themeTemplates), shown));
    if (type === "announcement") el.append(...drawAside(view, themeTemplates));
  }
  const art = cardArt(view);
  if (art !== null) {
    el.prepend(art);
    el.dataset.art = (view.card_art as { generated?: unknown }).generated === true ? "generated" : "picture"; // prettier-ignore
  }
  if (type === "now_playing") markRowArt(el, view);
  markAsOf(el, view);
  const footage = type === "tournament" ? drawFootage(view, media) : null;
  // The scoring frame's card or the live cycle's page holds it (#1089, r2-07, q7); elsewhere it
  // fills the phase behind.
  const card = el.querySelector(".lanstage-widget__tw-footage, .lanstage-widget__tw-shot, .lanstage-widget__tr-clip"); // prettier-ignore
  if (footage !== null && card !== null) card.prepend(footage);
  else if (footage !== null) {
    el.prepend(footage);
    el.classList.add("lanstage-has-footage");
  }
  return el;
}

/**
 * A full-screen announcement's nearby content (contracts/screen.md, `Claim.aside`, #780): the
 * device's clock, the widget Screen composed (the food orders, or now and next) and the claim's QR
 * to the details, in a column beside the card. Only a claim Screen gave an `aside` has one.
 */
function drawAside(view: View, themeTemplates: unknown): HTMLElement[] {
  const aside = view.aside as { widget?: unknown; view?: unknown } | null | undefined;
  if (typeof aside?.widget !== "string" || typeof aside.view !== "object" || aside.view === null)
    return [];
  const box = document.createElement("div");
  box.className = "lanstage-widget__aside";
  const clock = view.aside_clock;
  if (typeof clock === "object" && clock !== null)
    box.append(drawWidget("clock", null, clock as View, themeTemplates));
  box.append(drawWidget(aside.widget, null, aside.view as View, themeTemplates));
  box.append(...renderTree(ASIDE_QR, view));
  return [box];
}

/** A storyboard's video step: from its server-clock start, held while paused, skipped on failure. */
function drawStoryVideo(view: View, media: MediaOptions): HTMLElement[] {
  const claim = media.claimId ?? "";
  const item = videoItem(view, media.zone ?? "");
  const shown = item === null ? null : drawMedia(item, { ...media, nowMs: media.nowMs });
  if (shown === null) {
    skipVideo(claim, "video-unplayable", typeof view.url === "string" ? view.url : "");
    return [];
  }
  if (shown instanceof HTMLVideoElement) {
    shown.loop = false;
    shown.currentTime = videoPosition(view, media.nowMs);
    if (typeof view.paused_at === "string") shown.autoplay = false;
    shown.addEventListener("error", () => {
      skipVideo(claim, "video-playback-error", shown.error?.message ?? "");
    });
  } else {
    // A YouTube frame that never loads: offline, or YouTube refuses the embed.
    setTimeout(() => {
      if (shown.classList.contains("lanstage-is-failed"))
        skipVideo(claim, "youtube-playback-error", typeof view.url === "string" ? view.url : "");
    }, 9000);
  }
  return [shown];
}

/**
 * The card's own ground (contracts/theming.md, The two backgrounds): its art under a veil of the
 * theme's `surface` at the server's `veil`, so the box's text reads on any image.
 */
/** Each Playing now banner's picture, for the choice by its drawn width (art-fit.ts). */
function markRowArt(el: HTMLElement, view: View): void {
  const games = Array.isArray(view.games) ? (view.games as View[]) : [];
  const covers = el.querySelectorAll<HTMLElement>("img.lanstage-widget__cover");
  games
    .filter((g) => typeof g.art_url === "string")
    .forEach((g, i) => {
      const img = covers[i];
      if (img !== undefined && typeof g.art_fallback === "string")
        markArt(img, g.art_url as string, g.art_width, g.art_fallback);
    });
}

function cardArt(view: View): HTMLElement | null {
  const given = view.card_art as
    { url?: unknown; veil?: unknown; width?: unknown; fallback?: unknown } | null | undefined;
  const url = given?.url;
  const veil = given?.veil;
  if (typeof url !== "string" || !CARD_URL.test(url) || typeof veil !== "number") return null;
  const art = document.createElement("div");
  art.className = "lanstage-widget__art";
  art.setAttribute("aria-hidden", "true");
  art.style.backgroundImage = `url("${url.replace(/["\\]/g, "\\$&")}")`;
  art.style.setProperty("--lanstage-card-veil", String(Math.min(1, Math.max(0.5, veil))));
  if (typeof given?.fallback === "string") {
    markArt(art, url, given.width, given.fallback);
    art.dataset.artVeil = String(Math.min(1, Math.max(0.5, veil)));
  }
  return art;
}

/**
 * What a widget shows, beyond its place in the rotation: a new photo or playlist frame is a new
 * thing, so it fades in; other new data redraws in place. Each graph is a widget of its own, so
 * two boxes may show two graphs at once, never the same one (pool-place.ts).
 */
export function identity(type: string, view: View): string {
  // A new photo, or a new milestone, is a new thing: it pops in rather than redraws in place.
  if (type === "photo" || type === "photo_pop") return JSON.stringify(view.url);
  if (type === "milestone") return JSON.stringify([view.kind, view.value]);
  // Its label names its metric, window and colour (#987), its type the bars or the area (#1257).
  // Standings are one source per tournament (#1495, D9): a box tied to another is other content.
  if (type === "leaderboard" && typeof view.tournament_id === "string") return view.tournament_id;
  if (type === "activity_graph") return JSON.stringify([view.label, view.type]);
  if (type === "playlist") {
    const item = view.item as { url?: unknown; started_at?: unknown } | null | undefined;
    return JSON.stringify([item?.url, item?.started_at]);
  }
  return "";
}

/**
 * The view as it stands at `nowMs`: the clock's fields as the server builds them
 * (src/compose/widgets.ts), and the playlist's item, which moves on to `next_item` by itself. The
 * playlist keeps only the item it shows, so the push that later brings that same item redraws
 * nothing and a playing video never restarts. A hot game says since when it surges (sheet 15) in
 * the event's time: its view-model has only the instant (contracts/screen.md, Widgets).
 */
export function liveView(type: string, view: View, nowMs: number, timeZone: string): View {
  if (type === "hot_game") {
    const since = typeof view.since === "string" ? Date.parse(view.since) : NaN;
    if (Number.isNaN(since)) return view;
    const at = clockText(since, timeZone);
    // Who plays, where the view names them: five avatars, the first nicks and "+N" (r6-01).
    return {
      ...withWho(view, HOT_AVATARS),
      since_text: at,
      since_line: say("hot.since", { time: at }),
    };
  }
  if (type === "now_playing") return withTagWords(withPlayers(view));
  if (type === "top_games" || type === "voice_rooms") return withTagWords(view);
  if (type === "playlist") {
    const rest = Object.fromEntries(Object.entries(view).filter(([k]) => k !== "next_item"));
    return { ...rest, item: currentItem(view, nowMs) };
  }
  // The arrived food card's "6 min ago" (#1184, r5-02): the device's, so no rebuild each minute.
  if (type === "food_status" && typeof view.arrived === "object" && view.arrived !== null)
    return { ...view, arrived: withAgo(view.arrived as View, nowMs) };
  // A full-screen stage's or milestone's own clock (r5-09a, r5-03): the device's, as the clock's.
  if ((type === "tournament" || type === "milestone") && view.head_clock === true)
    return { ...view, head_clock: clockFields({}, nowMs, timeZone) };
  // The nearby content's clock is the device's, as the clock widget's is (#780).
  if (type === "announcement" && view.aside != null)
    return { ...view, aside_clock: clockFields({ qr: null }, nowMs, timeZone) };
  return type === "clock" ? clockFields(view, nowMs, timeZone) : view;
}

/** A list row's "new" or "rising" in the screen's language (`tag_text`); `tag` stays the look's class. */
function withTagWords(view: View): View {
  const said = (row: unknown) =>
    typeof row === "object" &&
    row !== null &&
    "tag" in row &&
    (row.tag === "new" || row.tag === "rising")
      ? { ...row, tag_text: say(row.tag === "new" ? "list.tag.new" : "list.tag.rising") }
      : row;
  return Object.fromEntries(
    Object.entries(view).map(([k, v]) => [k, Array.isArray(v) ? v.map(said) : v]),
  );
}

/** "6 min ago" from the view's `at`, in whole minutes, in the screen's language; "just now" first. */
function withAgo(view: View, nowMs: number): View {
  const at = typeof view.at === "string" ? Date.parse(view.at) : NaN;
  if (!Number.isFinite(at)) return view;
  const min = Math.max(0, Math.floor((nowMs - at) / 60_000));
  return { ...view, ago_text: min === 0 ? say("food.ago_now") : say("food.ago", { n: min }) };
}

const clockFields = (view: View, nowMs: number, timeZone: string): View => ({
  ...view,
  // To the minute, as the text shows it: else the clock redraws every second for nothing.
  iso: new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString(),
  time: clockText(nowMs, timeZone),
  date: dateText(nowMs, timeZone),
});

/** Widgets the device keeps current itself, also offline: they never dim (mockup 16). */
const KEPT_ON_DEVICE = new Set(["clock", "countdown", "playlist"]);
/** What makes a `checkin_qr` a live code (src/push/session.ts drops the same for its sample). */
const CODE_FIELDS = ["url", "image_url", "rotates_at", "valid_until", "qr"];

/**
 * A view as the screen may show it now. A check-in code past its `valid_until` (or, without one,
 * its `rotates_at`) checks no one in, so it shows its empty state instead, whatever the link: a
 * screen that heard no new code (offline, or a cold boot from the kept state before the 10 s mark)
 * must not send attendees to scan a dead one. Online the server pushes the next code at every
 * rotation, ahead of that time.
 */
export function shownView(type: string, view: View, nowMs: number): View {
  if (type !== "checkin_qr" || !codeExpired(view, nowMs)) return view;
  const out: View = { ...view, empty: true };
  for (const field of CODE_FIELDS) out[field] = null;
  return out;
}

/**
 * Offline, the widgets whose content the server keeps dim (`lanstage-is-stale`); the clock,
 * countdowns and the kept playlist run on at full strength.
 */
export const dimsOffline = (type: string): boolean => !KEPT_ON_DEVICE.has(type);

function codeExpired(view: View, nowMs: number): boolean {
  const until = typeof view.valid_until === "string" ? view.valid_until : view.rotates_at;
  if (typeof until !== "string") return false;
  const ms = Date.parse(until);
  return !Number.isNaN(ms) && nowMs >= ms;
}

/** A template's progress bar (templates.ts, `bar`) and the seconds it spans. */
const BAR_SPAN = /(?:^| )lanstage-widget__bar--(\d+)s(?: |$)/;

/**
 * The milliseconds a bar spans: from its class, or from its `lanstage-widget__bar-end` child, the
 * time one span after the bar's own (templates.ts, `CODE_BAR`). `undefined` for a time that is no
 * bar, `null` for a bar whose span is unknown.
 */
function barSpan(el: HTMLTimeElement, target: number): number | null | undefined {
  const fixed = BAR_SPAN.exec(el.className)?.[1];
  if (fixed !== undefined) return Number(fixed) * 1000;
  if (!el.classList.contains("lanstage-widget__bar")) return undefined;
  const end = Date.parse(
    el.querySelector(".lanstage-widget__bar-end")?.getAttribute("datetime") ?? "",
  );
  return Number.isNaN(end) || end <= target ? null : end - target;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** `00:47:18`: hours run past 24 rather than turn into days, so the text stays one shape. */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/**
 * Time gone by, rounded down where a countdown rounds up, so a heat's clock is never a second ahead
 * (#1092): minutes and seconds in its first hour, then hours too. The hour is decided on the
 * rounded seconds, so 59:59.6 still reads "59:59" rather than "00:00".
 */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 3600 ? `${two(Math.floor(s / 60))}:${two(s % 60)}` : countdownText(s * 1000);
}

/** Time left in hours and whole minutes, rounded up: "4 h 54 min", "2 h", "45 min". */
export function chipText(leftMs: number): string {
  const minutes = Math.max(1, Math.ceil(leftMs / 60_000));
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  if (h === 0) return `${String(m)} min`;
  return m === 0 ? `${String(h)} h` : `${String(h)} h ${String(m)} min`;
}

/**
 * A `<time datetime>` that a template leaves empty shows the time left to it, counted here: a
 * view-model carries only the target (`countdown.target_at`), and the device keeps counting, also
 * offline. One that holds text is the template's own and is left alone.
 */
export function fillCountdowns(root: ParentNode, nowMs: number): void {
  for (const el of root.querySelectorAll<HTMLTimeElement>("time[datetime]")) {
    // A bar's end is data for the bar, and an effects layer's time is when its moment began (fx.ts):
    // neither is a countdown, and a write here would also drop the layer's canvas.
    if (el.classList.contains("lanstage-widget__bar-end")) continue;
    if (el.classList.contains("lanstage-widget__fx")) continue;
    const target = Date.parse(el.getAttribute("datetime") ?? "");
    if (Number.isNaN(target)) continue;
    const span = barSpan(el, target);
    if (span === null) continue;
    if (span !== undefined) {
      // Empty before its last `span`, full at its time, gliding between (glide.ts, #922).
      setGlide(el, "--lanstage-progress", target - span, target, nowMs);
      continue;
    }
    if (el.textContent !== "" && el.dataset.lanstageCountdown === undefined) continue;
    el.dataset.lanstageCountdown ??= "";
    // The heat's time counts up from its start (#1089, 06a), minutes and seconds in its first hour.
    if (el.classList.contains("lanstage-widget__tw-elapsed")) {
      setText(el, elapsedText(nowMs - target));
      continue;
    }
    const left = target - nowMs;
    // The hero's chip (#779): when an earlier item starts, in words, so the card keeps one clock.
    // Once it has started the chip goes, also offline, rather than say "in 1 min" until a new state.
    if (el.classList.contains("lanstage-widget__chip-time")) {
      setHidden(el.closest<HTMLElement>(".lanstage-widget__chip"), left <= 0);
      setText(el, left <= 0 ? "" : say("countdown.chip_left", { left: chipText(left) }));
      continue;
    }
    // The run of show's next item says how long until it starts, in words, and stays silent once
    // it has (the server's next push moves on to the following item).
    if (el.classList.contains("lanstage-widget__in")) {
      setText(el, left <= 0 ? "" : say("agenda.in", { left: chipText(left) }));
      continue;
    }
    // The window's "Starts 23:00 · in 04:47" keeps its time and drops the countdown once it passes.
    setHidden(el.closest<HTMLElement>(".lanstage-widget__tw-in"), left <= 0);
    // A story's step counts its last hour as minutes and seconds, at hero size (sheet 08, 7).
    setText(
      el,
      left <= 3_600_000 && el.closest(".lanstage-is-claim") !== null
        ? countdownText(left).slice(3)
        : countdownText(left),
    );
  }
}

/**
 * The tick runs every second, and a write of what is already there is still a mutation, which may
 * lay the box out again (#1187): "in 8 h 43 min" changes once a minute.
 */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function setHidden(el: HTMLElement | null, hidden: boolean): void {
  if (el !== null && el.hidden !== hidden) el.hidden = hidden;
}
