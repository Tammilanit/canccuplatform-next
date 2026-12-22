// Every time Tournament sets for the hall is the tournament's setting (#1222): how long the
// results hold, how long an open lobby holds after the start, and how close to a session the race
// to the final plays. Today's values are the defaults; a bad stored value reads its default.
import { describe, expect, test } from "vitest";
import { changesAt, phaseUntil, raceTime, sessionPhase } from "../src/screen-phase.js";
import { tournamentSettings } from "../src/settings.js";
import { DEFAULT_SETTINGS } from "../src/store.js";
import type { Loaded } from "../src/store.js";
import { DEFAULT_TIMINGS, TIMINGS, timingOf } from "../src/timings.js";

const START = new Date("2026-10-29T17:00:00Z");
const min = (m: number) => START.getTime() + m * 60_000;

function session(over: Record<string, unknown>, settings: Record<string, unknown> = {}): Loaded {
  return {
    s: {
      status: "registration_closed",
      is_final: false,
      starts_at: START,
      lobby_opened_at: null,
      rooms: {},
      last_call_at: null,
      reveal: null,
      run: null,
      settings: { template: null },
      ...over,
    },
    t: { settings: { ...DEFAULT_SETTINGS, ...settings } },
    registrations: [{ state: "registered" }],
    matches: [],
  } as unknown as Loaded;
}

const revealed = { status: "finished", reveal: { at: new Date(min(0)).toISOString() } };
const lobby = { lobby_opened_at: new Date(min(-15)) };

describe("the hall's times (#1222)", () => {
  test("default to today's 5 min results, 10 min lobby hold and 90 min race", () => {
    expect(DEFAULT_TIMINGS).toMatchObject({
      reveal_minutes: 5,
      lobby_hold_minutes: 10,
      race_minutes: 90,
    });
    expect(DEFAULT_SETTINGS).toMatchObject(DEFAULT_TIMINGS);
    expect(tournamentSettings({})).toMatchObject(DEFAULT_TIMINGS);
  });

  test("are saved within their ranges", () => {
    const s = { reveal_minutes: 30, lobby_hold_minutes: 0, race_minutes: 360 };
    expect(tournamentSettings(s)).toMatchObject(s);
    expect(TIMINGS.reveal_minutes).toMatchObject({ min: 1, max: 30 });
    expect(TIMINGS.lobby_hold_minutes).toMatchObject({ min: 0, max: 60 });
    expect(TIMINGS.race_minutes).toMatchObject({ min: 0, max: 360 });
  });

  test.each([
    ["reveal_minutes", 0],
    ["reveal_minutes", 31],
    ["lobby_hold_minutes", -1],
    ["lobby_hold_minutes", 61],
    ["race_minutes", -1],
    ["race_minutes", 361],
    ["race_minutes", 2.5],
  ])("refuse %s %s", (field, value) => {
    expect(() => tournamentSettings({ [field]: value })).toThrow(field);
  });

  test("a bad stored value reads its default, and a save over it keeps working", () => {
    const bad = { reveal_minutes: "5", lobby_hold_minutes: 999, race_minutes: null, champion_minutes: -3 }; // prettier-ignore
    const stored = { ...DEFAULT_SETTINGS, ...bad } as unknown as typeof DEFAULT_SETTINGS;
    for (const k of [
      "reveal_minutes",
      "lobby_hold_minutes",
      "race_minutes",
      "champion_minutes",
    ] as const)
      // prettier-ignore
      expect(timingOf(stored, k)).toBe(DEFAULT_TIMINGS[k]);
    expect(tournamentSettings({ final_size: 6 }, stored)).toMatchObject({
      final_size: 6,
      reveal_minutes: 5,
      lobby_hold_minutes: 10,
      race_minutes: 90,
      champion_minutes: 10,
    });
    const shown = session(revealed, bad);
    expect(sessionPhase(shown, min(4), false)?.kind).toBe("reveal");
    expect(sessionPhase(shown, min(5), false)).toBeNull();
  });

  test("a tournament saved before them plays as today", () => {
    const { reveal_minutes, lobby_hold_minutes, race_minutes, ...old } = DEFAULT_SETTINGS;
    expect([reveal_minutes, lobby_hold_minutes, race_minutes]).toEqual([5, 10, 90]);
    const shown = session(revealed);
    (shown.t as unknown as { settings: unknown }).settings = old;
    expect(sessionPhase(shown, min(4), false)?.kind).toBe("reveal");
    expect(sessionPhase(shown, min(5), false)).toBeNull();
    expect(phaseUntil({ kind: "reveal", l: shown })).toBe(min(5));
    const open = session(lobby);
    (open.t as unknown as { settings: unknown }).settings = old;
    expect(sessionPhase(open, min(9), false)?.kind).toBe("lobby");
    expect(sessionPhase(open, min(10), false)).toBeNull();
    const ahead = session({});
    (ahead.t as unknown as { settings: unknown }).settings = old;
    expect(raceTime([ahead], min(-90))).toBe(true);
    expect(raceTime([ahead], min(-91))).toBe(false);
  });
});

describe("the screens follow them (#1222)", () => {
  test("the results hold their tournament's minutes", () => {
    const shown = session(revealed, { reveal_minutes: 2 });
    expect(sessionPhase(shown, min(1), false)?.kind).toBe("reveal");
    expect(sessionPhase(shown, min(2), false)).toBeNull();
    expect(phaseUntil({ kind: "reveal", l: shown })).toBe(min(2));
    expect(changesAt([shown], min(1))).toBe(min(2));
  });

  test("an open lobby holds its tournament's minutes after the start", () => {
    const open = session(lobby, { lobby_hold_minutes: 3 });
    expect(sessionPhase(open, min(2), false)?.kind).toBe("lobby");
    expect(sessionPhase(open, min(3), false)).toBeNull();
    expect(changesAt([open], min(1))).toBe(min(3));
    // 0: the lobby gives the screens back at the start.
    expect(sessionPhase(session(lobby, { lobby_hold_minutes: 0 }), min(0), false)).toBeNull();
  });

  test("the race plays its tournament's minutes around a session", () => {
    const ahead = session({}, { race_minutes: 30 });
    expect(raceTime([ahead], min(-31))).toBe(false);
    expect(raceTime([ahead], min(-30))).toBe(true);
    expect(changesAt([ahead], min(-40))).toBe(min(-30));
    const done = session(revealed, { race_minutes: 30 });
    expect(raceTime([done], min(30))).toBe(true);
    expect(raceTime([done], min(31))).toBe(false);
  });

  test("0 minutes: no race", () => {
    const zero = session({}, { race_minutes: 0 });
    expect(raceTime([zero], min(0))).toBe(false);
    expect(raceTime([session(revealed, { race_minutes: 0 })], min(0))).toBe(false);
  });
});
