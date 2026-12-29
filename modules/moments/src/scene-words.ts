/**
 * A scene in the organiser's words (#1705, the accepted drawing scenes-1280): its reasons by the
 * run of show's kind names, its changes by what they do. The stored keys stay in the scene, the
 * API and the `why` a zone's pass records.
 */
import type { Condition, Scene } from "./scenes.js";

/** A kind's name from the event's list; one the event no longer has reads as its key in words. */
export type KindName = (key: string) => string;
export const kindWords: KindName = (key) => {
  const words = key.replaceAll("_", " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

export const MOTION_WORDS: Record<string, string> = {
  none: "Still",
  calm: "Calm",
  lively: "Lively",
  party: "Party",
  calmer: "A step calmer",
  livelier: "A step livelier",
};
export const MOOD_WORDS: Record<string, string> = {
  build_up: "Build-up",
  doors: "Doors",
  peak: "Peak",
  wind_down: "Wind down",
  quiet_hours: "Quiet hours",
};
/** The main spot's features a scene may leave out (contracts/screen.md, The Director). */
export const FEATURE_WORDS: Record<string, string> = {
  bracket: "Bracket",
  leaderboard: "Leaderboard",
  countdown: "Countdown",
  playlist: "Playlist",
  photo: "Photos",
  hot_game: "Hot game",
  today_numbers: "Today's numbers",
};

/** The editor's label of each reason, as the drawing has them. */
export const REASON_LABELS: Record<Condition["type"], string> = {
  time: "Time of day",
  agenda: "The run of show has",
  checkins: "Check-ins an hour",
  presence: "People online",
  games: "A game is surging",
  crew: "Crew presses the button",
};

/** "Quiet hours are on", "Doors are on", "Tournament is on": a plural last name takes "are". */
const plural = (name: string): boolean => /[^s]s$/i.test(name.trim());

function reasonWords(c: Condition, kind: KindName): string {
  switch (c.type) {
    case "time":
      return `between ${c.from} and ${c.to}`;
    case "agenda": {
      const names = c.kinds.map(kind);
      const many = plural(names.at(-1) ?? "");
      const who = names.join(" or ");
      return c.starts_within_minutes === undefined
        ? `${who} ${many ? "are" : "is"} on`
        : `${who} ${many ? "start" : "starts"} within ${String(c.starts_within_minutes)} min`;
    }
    case "checkins":
      return `over ${String(c.over)} check-ins an hour`;
    case "presence":
      return c.over !== undefined && c.under !== undefined
        ? `between ${String(c.over)} and ${String(c.under)} people online`
        : c.over !== undefined
          ? `over ${String(c.over)} people online`
          : `under ${String(c.under ?? 0)} people online`;
    case "games":
      return "a game is surging";
    case "crew":
      return "the crew button";
  }
}

/** When a scene comes on, as its row in the list says it. */
export function whenWords(s: Scene, kind: KindName = kindWords): string {
  if (s.when.length === 0) return "Always, when nothing above fits";
  const text = s.when.map((c) => reasonWords(c, kind)).join(", or ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** The closed "More" line: what it holds, or what in it is set. */
export function moreWords(s: Scene): string {
  const t = s.then;
  const set = [
    t.palette === null ? null : "own colours",
    t.sound === null ? null : t.sound ? "sound on" : "sound off",
    t.quiet ? "quiet mode" : null,
    t.hero_off.length === 0
      ? null
      : `the main spot leaves out ${t.hero_off.map((f) => (FEATURE_WORDS[f] ?? f).toLowerCase()).join(", ")}`,
    s.hold_minutes === 0 ? null : `holds ${String(s.hold_minutes)} min`,
    s.blend_seconds === 0 ? null : `blends over ${String(s.blend_seconds)} s`,
  ].filter((x) => x !== null);
  return set.length === 0
    ? "Colours, sound, what the main spot leaves out, how long it stays"
    : `Set: ${set.join(", ")}`;
}

/** What a scene changes, as one plain line: a reader's row, who has no editor to open. */
export function thenWords(s: Scene): string {
  const t = s.then;
  const parts = [
    t.motion === null ? null : (MOTION_WORDS[t.motion] ?? t.motion).toLowerCase(),
    ...Object.entries(t.layouts).map(([z, l]) => `${l} in ${z}`),
    t.stage_mood === null
      ? null
      : `stage: ${(MOOD_WORDS[t.stage_mood] ?? t.stage_mood).toLowerCase()}`,
    t.palette === null ? null : "own palette",
    t.sound === null ? null : t.sound ? "sound on" : "sound off",
    t.quiet ? "quiet mode" : null,
    t.hero_off.length === 0 ? null : `no ${t.hero_off.join(", ").replace(/_/g, " ")}`,
  ].filter((p) => p !== null);
  return parts.length === 0 ? "Keeps the look as it is" : parts.join(" · ");
}
