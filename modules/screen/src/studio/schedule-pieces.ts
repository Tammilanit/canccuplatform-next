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
  playlist: string | null;
  /** The sub-columns of its lane it takes: its block's, and the free room beside it (#1717). */
  from: number;
  to: number;
  /** Its words: none, one line, or the name over a second line. */
  lines: string[];
}

export interface PieceWords {
  /** "Waits for Welcome loop". */
  waits: (playlist: string) => string;
  /** "23:00–02:00". */
  span: (startsAt: string, endsAt: string) => string;
}

type Stretch = Omit<BlockPiece, "from" | "to" | "lines">;

/**
 * The block's stretches in order, each cut where the free room beside it in `lane` changes, so a
 * part where the window is alone spans the lane (#1717). The first stretch with a part tall enough
 * for a line names the window in the widest such part, with what it waits for where it waits;
 * the first where it plays names it again, with the time it plays from to its end. A later
 * waiting stretch says what it waits for; a later playing one says nothing.
 */
export function blockPieces(
  block: ScheduleBlock,
  words: PieceWords,
  lane: readonly ScheduleBlock[] = [block],
): BlockPiece[] {
  const stretches: Stretch[] = [];
  let at = { minute: block.startMinute, iso: block.startsAt };
  const plays = (endMinute: number, endsAt: string) => {
    if (endMinute > at.minute) {
      stretches.push({ kind: "plays", startMinute: at.minute, endMinute, startsAt: at.iso, endsAt, playlist: null }); // prettier-ignore
    }
  };
  for (const l of block.losing) {
    plays(l.startMinute, l.startsAt);
    stretches.push({ ...pick(l), kind: "waits", playlist: l.to });
    at = { minute: l.endMinute, iso: l.endsAt };
  }
  plays(block.endMinute, block.endsAt);
  const pieces: BlockPiece[] = [];
  let named = false;
  let played = false;
  const fits = (p: Stretch) => p.endMinute - p.startMinute >= ONE_LINE;
  for (const stretch of stretches) {
    // A stretch tall enough for a line whose cut parts all are not stays whole in its own
    // sub-column, as before the widening, so its line is drawn whole, not clipped (#1717).
    const cut = byRoom(block, stretch, lane);
    const parts = fits(stretch) && !cut.some(fits) ? [{ ...stretch, from: block.column, to: block.column, lines: [] }] : cut; // prettier-ignore
    const first = stretch.kind === "plays" && !played;
    if (stretch.kind === "plays") played = true;
    // The tall enough part with the most sub-columns, the first of those with as many: a part
    // too narrow for the name would hide it while a later one spans the lane (#1717).
    const part = parts
      .filter(fits)
      .reduce<BlockPiece | undefined>((best, p) => (best === undefined || p.to - p.from > best.to - best.from ? p : best), undefined); // prettier-ignore
    if (part !== undefined) {
      const tall = part.endMinute - part.startMinute;
      if (stretch.kind === "waits" && named) {
        part.lines = [words.waits(stretch.playlist ?? "")];
      } else if (!named || first) {
        // The name, over the time it plays from to its end, or over what it waits for.
        const second = stretch.kind === "waits" ? words.waits(stretch.playlist ?? "") : words.span(stretch.startsAt, block.endsAt); // prettier-ignore
        part.lines =
          tall >= TWO_LINES ? [block.playlistName, second] : [`${block.playlistName} ${second}`];
        named = true;
      }
    }
    pieces.push(...parts);
  }
  // A block too short for any line keeps its name, clipped, as a short block always did.
  const head = pieces[0];
  if (!named && head !== undefined) head.lines = [block.playlistName];
  return pieces;
}

/** A stretch cut where another block of the lane starts or ends; parts with the same room are one. */
function byRoom(block: ScheduleBlock, s: Stretch, lane: readonly ScheduleBlock[]): BlockPiece[] {
  // Each cut's instant is the other block's own, so a clock change inside a stretch moves nothing.
  const cuts = new Map([
    [s.startMinute, s.startsAt],
    [s.endMinute, s.endsAt],
  ]);
  for (const b of lane) {
    if (b.startMinute > s.startMinute && b.startMinute < s.endMinute) cuts.set(b.startMinute, b.startsAt); // prettier-ignore
    if (b.endMinute > s.startMinute && b.endMinute < s.endMinute) cuts.set(b.endMinute, b.endsAt);
  }
  const minutes = [...cuts.keys()].sort((a, b) => a - b);
  const parts: BlockPiece[] = [];
  for (let i = 0; i + 1 < minutes.length; i += 1) {
    const [start, end] = [minutes[i] as number, minutes[i + 1] as number];
    const room = freeBeside(block, start, end, lane);
    const last = parts.at(-1);
    if (last !== undefined && last.from === room.from && last.to === room.to) {
      last.endMinute = end;
      last.endsAt = cuts.get(end) as string;
      continue;
    }
    const startsAt = cuts.get(start) as string;
    parts.push({ ...s, startMinute: start, endMinute: end, startsAt, endsAt: cuts.get(end) as string, ...room, lines: [] }); // prettier-ignore
  }
  return parts;
}

const pick = (l: { startMinute: number; endMinute: number; startsAt: string; endsAt: string }) => ({
  startMinute: l.startMinute,
  endMinute: l.endMinute,
  startsAt: l.startsAt,
  endsAt: l.endsAt,
});

/** A name this long or longer needs room for 8 characters and the ellipsis (studio-schedule.css). */
const SHORT_NAME = 8;

/**
 * A stretch's first line split into its name and the rest, where the name is shorter than 8
 * characters (#1717): such a name is drawn wherever it fits whole, though its stretch is too
 * narrow for 8 characters, and the rest only as far as it fits. Null where the name is longer or
 * the line does not start with it: the line keeps the limit of 8 characters and the ellipsis.
 * The rest keeps its space, so the button's text still reads "Menu 18:15–19:15".
 */
export function shortName(name: string, line: string): { name: string; rest: string } | null {
  if ([...new Intl.Segmenter().segment(name)].length >= SHORT_NAME) return null;
  if (line === name) return { name, rest: "" };
  return line.startsWith(`${name} `) ? { name, rest: line.slice(name.length) } : null;
}

/**
 * The hours whose label the now badge would lie on: the badge (about 22 minutes tall at 3 rem an
 * hour) sits centred on the now line, an hour's label (as tall) under its hour line.
 */
export function coveredHours(minute: number): (hour: number) => boolean {
  return (hour) => hour > minute - 34 && hour < minute + 12;
}

/**
 * The sub-columns of its lane a stretch of `block` from `start` to `end` may take (#1717): its
 * block's own, and the free room beside it, as a calendar widens an event into free room. Each
 * free sub-column goes to one block only, so no two stretches lie on each other: the live block
 * left of it takes it, widening right up to the next live block, and only the left-most live
 * block widens left, down to the first. Only the block's own overlap group shares its
 * sub-columns, and no other group overlaps it in time, so the lane's blocks are checked by time.
 */
export function freeBeside(
  block: ScheduleBlock,
  start: number,
  end: number,
  lane: readonly ScheduleBlock[],
): { from: number; to: number } {
  const live = lane.filter((b) => b !== block && b.endMinute > start && b.startMinute < end);
  const free = (column: number) => live.every((b) => b.column !== column);
  const from = live.some((b) => b.column < block.column) ? block.column : 0;
  let to = block.column;
  while (to < block.columns - 1 && free(to + 1)) to += 1;
  return { from, to };
}
