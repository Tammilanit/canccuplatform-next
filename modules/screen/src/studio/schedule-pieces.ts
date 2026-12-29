/**
 * The schedule calendar's shapes (#1706, drawings sched-1280 and sched-390): whether the page shows
 * one day at a time, a window's block as the stretches where it plays (filled) and where it waits
 * for another (dashed), each stretch with its own words, and the hour labels the now badge covers.
 * A stretch clips its own words, so no two labels ever lie on each other.
 */
import type { ScheduleBlock } from "./schedule-model.js";

/** Columns (days × zones) that still sit side by side at a readable width on a PC. */
export const SIDE_BY_SIDE_MAX = 3;

/**
 * One day at a time with the day picker, unless the days fit side by side: every zone, or many
 * days, take one day; one zone over a few days keeps them side by side, as before.
 */
export const oneDayShown = (zones: number, days: number): boolean =>
  days <= 1 || Math.max(1, zones) * days > SIDE_BY_SIDE_MAX;

/** Minutes at 3 rem an hour that one line of a block takes (0.25 rem padding, 0.9375 rem line). */
const ONE_LINE = 24;
/** And two lines. */
const TWO_LINES = 43;

export interface BlockPiece {
  kind: "plays" | "waits";
  startMinute: number;
  endMinute: number;
  startsAt: string;
  endsAt: string;
  /** For a waiting stretch, the playlist that plays instead. */
  to: string | null;
  /** Its words: none, one line, or the name over a second line. */
  lines: string[];
}

export interface PieceWords {
  /** "Waits for Welcome loop". */
  waits: (playlist: string) => string;
  /** "23:00–02:00". */
  span: (startsAt: string, endsAt: string) => string;
}

/**
 * The block's stretches in order. The first stretch tall enough for a line names the window, with
 * what it waits for where it waits; the first where it plays names it again, with the time it plays
 * from to its end. A later waiting stretch says what it waits for; a later playing one says nothing.
 */
export function blockPieces(block: ScheduleBlock, words: PieceWords): BlockPiece[] {
  const pieces: BlockPiece[] = [];
  let at = { minute: block.startMinute, iso: block.startsAt };
  const plays = (endMinute: number, endsAt: string) => {
    if (endMinute > at.minute) {
      pieces.push({ kind: "plays", startMinute: at.minute, endMinute, startsAt: at.iso, endsAt, to: null, lines: [] }); // prettier-ignore
    }
  };
  for (const l of block.losing) {
    plays(l.startMinute, l.startsAt);
    pieces.push({ ...pick(l), kind: "waits", to: l.to, lines: [] });
    at = { minute: l.endMinute, iso: l.endsAt };
  }
  plays(block.endMinute, block.endsAt);
  let named = false;
  let played = false;
  for (const p of pieces) {
    const tall = p.endMinute - p.startMinute;
    const first = p.kind === "plays" && !played;
    if (p.kind === "plays") played = true;
    if (tall < ONE_LINE) continue;
    if (p.kind === "waits" && named) {
      p.lines = [words.waits(p.to ?? "")];
    } else if (!named || first) {
      // The name, over the time it plays from to its end, or over what it waits for.
      const second = p.kind === "waits" ? words.waits(p.to ?? "") : words.span(p.startsAt, block.endsAt); // prettier-ignore
      p.lines =
        tall >= TWO_LINES ? [block.playlistName, second] : [`${block.playlistName} ${second}`];
      named = true;
    }
  }
  // A block too short for any line keeps its name, clipped, as a short block always did.
  const first = pieces[0];
  if (!named && first !== undefined) first.lines = [block.playlistName];
  return pieces;
}

const pick = (l: { startMinute: number; endMinute: number; startsAt: string; endsAt: string }) => ({
  startMinute: l.startMinute,
  endMinute: l.endMinute,
  startsAt: l.startsAt,
  endsAt: l.endsAt,
});

/**
 * The hours whose label the now badge would lie on: the badge (about 22 minutes tall at 3 rem an
 * hour) sits centred on the now line, an hour's label (as tall) under its hour line.
 */
export function coveredHours(minute: number): (hour: number) => boolean {
  return (hour) => hour > minute - 34 && hour < minute + 12;
}
