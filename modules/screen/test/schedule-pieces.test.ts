/**
 * The calendar's shapes (#1706, drawings sched-1280 and sched-390): one day at a time where the
 * days do not fit side by side; a window drawn dashed where it waits, with one line that says for
 * what, and filled from the time it plays; and no two labels on each other: each stretch's words
 * stay inside it, the first tall enough names the window, and the now badge hides the hour it
 * would lie on.
 */
import { describe, expect, it } from "vitest";
import type { ScheduleBlock } from "../src/studio/schedule-model.js";
import {
  blockPieces,
  coveredHours,
  freeBeside,
  shortName,
  oneDayShown,
} from "../src/studio/schedule-pieces.js";

const hhmm = (iso: string) => iso.slice(11, 16);
const words = {
  waits: (playlist: string) => `Waits for ${playlist}`,
  span: (a: string, b: string) => `${hhmm(a)}–${hhmm(b)}`,
};
const at = (minute: number) => new Date(Date.UTC(2026, 11, 28) + minute * 60_000).toISOString();
const block = (start: number, end: number, losing: [number, number, string][] = []) =>
  ({
    scheduleId: "w",
    playlistName: "Evening sponsors",
    priority: 5,
    boundTo: null,
    continuesBefore: false,
    continuesAfter: false,
    column: 0,
    columns: 1,
    startMinute: start,
    endMinute: end,
    startsAt: at(start),
    endsAt: at(end),
    losing: losing.map(([s, e, to]) => ({
      startMinute: s,
      endMinute: e,
      startsAt: at(s),
      endsAt: at(e),
      to,
      lostOn: "priority",
    })),
  }) as ScheduleBlock;
const shape = (b: ScheduleBlock) =>
  blockPieces(b, words).map((p) => [p.kind, p.startMinute, p.endMinute, p.lines]);

describe("one day at a time", () => {
  it("shows one day for every zone or many days, and a few days of one zone side by side", () => {
    expect(oneDayShown(3, 4)).toBe(true);
    expect(oneDayShown(1, 4)).toBe(true);
    expect(oneDayShown(2, 2)).toBe(true);
    expect(oneDayShown(1, 2)).toBe(false);
    expect(oneDayShown(1, 3)).toBe(false);
    expect(oneDayShown(3, 1)).toBe(true);
  });
});

describe("a window's stretches", () => {
  it("is one filled stretch, named with its time, where it never waits", () => {
    expect(shape(block(420, 1440))).toEqual([["plays", 420, 1440, ["Evening sponsors", "07:00–00:00"]]]); // prettier-ignore
  });

  it("is dashed while it waits, saying for what, and filled from the time it plays", () => {
    // 19:15–02:00, waiting for the welcome loop until 23:00 (the drawing's evening sponsors).
    expect(shape(block(1155, 1560, [[1155, 1380, "Welcome loop"]]))).toEqual([
      ["waits", 1155, 1380, ["Evening sponsors", "Waits for Welcome loop"]],
      ["plays", 1380, 1560, ["Evening sponsors", "23:00–02:00"]],
    ]);
  });

  it("names a later wait with one line, and a stretch after it with none", () => {
    expect(shape(block(480, 1380, [[1095, 1155, "Menu"]]))).toEqual([
      ["plays", 480, 1095, ["Evening sponsors", "08:00–23:00"]],
      ["waits", 1095, 1155, ["Waits for Menu"]],
      ["plays", 1155, 1380, []],
    ]);
  });

  it("gives each of two waits in a row its own line", () => {
    expect(
      shape(
        block(1080, 1560, [
          [1080, 1095, "Welcome loop"],
          [1095, 1155, "Menu"],
          [1155, 1380, "Welcome loop"],
        ]),
      ),
    ).toEqual([
      // prettier-ignore
      // 15 minutes is too short for a line: the next stretch names the window.
      ["waits", 1080, 1095, []],
      ["waits", 1095, 1155, ["Evening sponsors", "Waits for Menu"]],
      ["waits", 1155, 1380, ["Waits for Welcome loop"]],
      ["plays", 1380, 1560, ["Evening sponsors", "23:00–02:00"]],
    ]);
  });

  it("puts both words on one line where two do not fit, and keeps a tiny block's name", () => {
    expect(shape(block(600, 630))).toEqual([["plays", 600, 630, ["Evening sponsors 10:00–10:30"]]]); // prettier-ignore
    expect(shape(block(600, 615))).toEqual([["plays", 600, 615, ["Evening sponsors"]]]);
  });
});

describe("the now badge", () => {
  it("hides the hour label it would lie on, and only that one", () => {
    // 14:51, as drawn: 15:00 goes, 14:00 stays.
    const covered = coveredHours(14 * 60 + 51);
    expect(covered(15 * 60)).toBe(true);
    expect(covered(14 * 60)).toBe(false);
    expect(covered(16 * 60)).toBe(false);
    // 14:20: the badge reaches up to the 14:00 label's line.
    expect(coveredHours(14 * 60 + 20)(14 * 60)).toBe(true);
    expect(coveredHours(14 * 60 + 40)(14 * 60)).toBe(false);
  });
});

describe("the free width beside a stretch (#1717)", () => {
  // Main hall from 18:00: the welcome loop, the evening sponsors and the menu, side by side.
  const placed = (b: ScheduleBlock, column: number, columns: number) =>
    Object.assign(b, { column, columns });
  const loop = placed(block(480, 1380), 0, 3);
  const evening = placed(block(1080, 1560), 1, 3);
  const menu = placed(block(1095, 1155), 2, 3);
  const lane = [loop, evening, menu];

  it("gives a stretch every sub-column free beside it over its whole time", () => {
    expect(freeBeside(evening, 1380, 1560, lane)).toEqual({ from: 0, to: 2 });
    expect(freeBeside(evening, 1155, 1380, lane)).toEqual({ from: 1, to: 2 });
    expect(freeBeside(loop, 1155, 1380, lane)).toEqual({ from: 0, to: 0 });
  });

  it("keeps a stretch to its own sub-column where others lie on both sides", () => {
    expect(freeBeside(evening, 1095, 1155, lane)).toEqual({ from: 1, to: 1 });
    expect(freeBeside(menu, 1095, 1155, lane)).toEqual({ from: 2, to: 2 });
  });

  const wide = (b: ScheduleBlock, l: readonly ScheduleBlock[]) =>
    blockPieces(b, words, l).map((p) => [p.kind, p.startMinute, p.endMinute, p.from, p.to, p.lines]); // prettier-ignore

  it("splits a stretch where the room beside it changes, and names it where it is wide", () => {
    // The loop is alone until 18:00: its name lies across the lane, not in a third of it.
    expect(wide(loop, lane)).toEqual([
      ["plays", 480, 1080, 0, 2, ["Evening sponsors", "08:00–23:00"]],
      ["plays", 1080, 1380, 0, 0, []],
    ]);
  });

  it("widens each wait of the evening sponsors by itself, and fills the lane from 23:00", () => {
    const waiting = Object.assign(
      block(1080, 1560, [
        [1080, 1095, "Welcome loop"],
        [1095, 1155, "Menu"],
        [1155, 1380, "Welcome loop"],
      ]),
      { column: 1, columns: 3 },
    );
    expect(wide(waiting, [loop, waiting, menu])).toEqual([
      ["waits", 1080, 1095, 1, 2, []],
      ["waits", 1095, 1155, 1, 1, ["Evening sponsors", "Waits for Menu"]],
      ["waits", 1155, 1380, 1, 2, ["Waits for Welcome loop"]],
      ["plays", 1380, 1560, 0, 2, ["Evening sponsors", "23:00–02:00"]],
    ]);
  });

  it("names a split stretch in its tall enough part with the most room", () => {
    // 08:10–10:00 is tall enough but a half of the lane; from 10:00 the window spans it.
    const early = placed(block(480, 1380), 0, 2);
    const later = placed(block(490, 600), 1, 2);
    expect(wide(early, [early, later])).toEqual([
      ["plays", 480, 490, 0, 1, []],
      ["plays", 490, 600, 0, 0, []],
      ["plays", 600, 1380, 0, 1, ["Evening sponsors", "08:00–23:00"]],
    ]);
  });

  it("names a split stretch in its first part when the tall enough parts have the same room", () => {
    const early = placed(block(480, 1380), 0, 2);
    const later = placed(block(600, 700), 1, 2);
    expect(blockPieces(early, words, [early, later]).map((p) => p.lines.length)).toEqual([2, 0, 0]);
  });

  it("keeps a short stretch whole in its own sub-column where no cut part fits its line", () => {
    // A 10:00–10:30 beside B 10:15–12:00: cut at 10:15, neither 15-minute part fits a line.
    const a = placed(block(600, 630), 0, 2);
    const b = placed(block(615, 720), 1, 2);
    expect(wide(a, [a, b])).toEqual([["plays", 600, 630, 0, 0, ["Evening sponsors 10:00–10:30"]]]);
  });

  it("keeps a 30-minute wait's line where the cut parts are too short for it", () => {
    const a = placed(block(480, 1380, [[600, 630, "Menu"]]), 0, 2);
    const b = placed(block(615, 720), 1, 2);
    expect(wide(a, [a, b])).toEqual([
      ["plays", 480, 600, 0, 1, ["Evening sponsors", "08:00–23:00"]],
      ["waits", 600, 630, 0, 0, ["Waits for Menu"]],
      ["plays", 630, 720, 0, 0, []],
      ["plays", 720, 1380, 0, 1, []],
    ]);
  });

  it("gives a free sub-column to one block only, the one left of it", () => {
    // A 10:00–20:00, B 10:00–11:00, C 10:30–20:00: B's column is free from 11:00 on.
    const a = placed(block(600, 1200), 0, 3);
    const b = placed(block(600, 660), 1, 3);
    const c = placed(block(630, 1200), 2, 3);
    const abc = [a, b, c];
    expect(freeBeside(a, 660, 1200, abc)).toEqual({ from: 0, to: 1 });
    expect(freeBeside(c, 660, 1200, abc)).toEqual({ from: 2, to: 2 });
    const pieces = abc.flatMap((x) => blockPieces(x, words, abc));
    for (const [i, p] of pieces.entries()) {
      for (const q of pieces.slice(i + 1)) {
        const inTime = p.startMinute < q.endMinute && q.startMinute < p.endMinute;
        const inColumn = p.from <= q.to && q.from <= p.to;
        expect(inTime && inColumn, `${JSON.stringify(p)} lies on ${JSON.stringify(q)}`).toBe(false);
      }
    }
  });

  it("lets the left-most block take the free room down to the first sub-column", () => {
    const a = placed(block(600, 660), 0, 2);
    const b = placed(block(600, 1200), 1, 2);
    expect(freeBeside(b, 660, 1200, [a, b])).toEqual({ from: 0, to: 1 });
  });
});

describe("a short name drawn wherever it fits (#1717)", () => {
  it("splits a line that starts with a name shorter than 8 characters from what follows", () => {
    expect(shortName("Menu", "Menu")).toEqual({ name: "Menu", rest: "" });
    expect(shortName("Menu", "Menu 18:15–19:15")).toEqual({ name: "Menu", rest: " 18:15–19:15" });
  });

  it("keeps the limit of 8 characters and the ellipsis for a longer name", () => {
    expect(shortName("Welcome loop", "Welcome loop")).toBeNull();
    expect(shortName("Sponsors", "Sponsors 08:00–23:00")).toBeNull();
  });

  it("leaves a line that does not start with the name as it is", () => {
    expect(shortName("Menu", "Waits for Welcome loop")).toBeNull();
    expect(shortName("Menu", "Menus")).toBeNull();
  });
});
