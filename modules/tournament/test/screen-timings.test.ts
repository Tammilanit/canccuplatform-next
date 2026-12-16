// The final's timings on the screens are each tournament's settings (#1184; frame r5-08b): how
// long the champion holds, how early the finalist intro starts and each finalist card's dwell.
import { describe, expect, test } from "vitest";
import { changesAt, phaseUntil, sessionPhase } from "../src/screen-phase.js";
import { tournamentSettings } from "../src/settings.js";
import { phaseSince } from "../src/screen-window.js";
import { DEFAULT_SETTINGS } from "../src/store.js";
import type { Loaded } from "../src/store.js";

const START = new Date("2026-10-29T17:00:00Z");
const min = (m: number) => START.getTime() + m * 60_000;

function final(over: Record<string, unknown>, settings: Record<string, unknown> = {}): Loaded {
  return {
    s: {
      status: "registration_closed",
      is_final: true,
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
    registrations: [],
    matches: [],
  } as unknown as Loaded;
}

describe("the settings (#1184)", () => {
  test("default to the product owner's 10 min, 10 min and 10 s", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      champion_minutes: 10,
      finalist_intro_minutes: 10,
      finalist_card_seconds: 10,
    });
    expect(tournamentSettings({})).toMatchObject({
      champion_minutes: 10,
      finalist_intro_minutes: 10,
      finalist_card_seconds: 10,
    });
  });

  test("are saved within their ranges", () => {
    const s = { champion_minutes: 25, finalist_intro_minutes: 0, finalist_card_seconds: 60 };
    expect(tournamentSettings(s)).toMatchObject(s);
  });

  test.each([
    ["champion_minutes", 0],
    ["champion_minutes", 61],
    ["finalist_intro_minutes", -1],
    ["finalist_intro_minutes", 61],
    ["finalist_card_seconds", 4],
    ["finalist_card_seconds", 61],
    ["finalist_card_seconds", 7.5],
  ])("refuse %s %s", (field, value) => {
    expect(() => tournamentSettings({ [field]: value })).toThrow(field);
  });

  test("a tournament saved before them reads the defaults", () => {
    const old = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
    delete old.champion_minutes;
    delete old.finalist_intro_minutes;
    delete old.finalist_card_seconds;
    const done = final({ status: "finished", reveal: { at: new Date(min(0)).toISOString() } });
    (done.t as unknown as { settings: unknown }).settings = old;
    expect(sessionPhase(done, min(9), true)?.kind).toBe("champion");
    expect(sessionPhase(done, min(10), true)?.kind).not.toBe("champion");
  });
});

describe("the screens follow them (#1184)", () => {
  const revealed = { status: "finished", reveal: { at: new Date(min(0)).toISOString() } };

  test("the champion holds its tournament's minutes", () => {
    const done = final(revealed, { champion_minutes: 3 });
    expect(sessionPhase(done, min(2), true)?.kind).toBe("champion");
    // A short hold ends the final's phases: its reveal (5 min) never comes back after the champion.
    expect(sessionPhase(done, min(3), true)).toBeNull();
    expect(sessionPhase(done, min(4), true)).toBeNull();
    expect(changesAt([done], min(1))).toBe(min(3));
    expect(phaseUntil({ kind: "champion", l: done })).toBe(min(3));
    expect(phaseSince("champion", done)).toBe(new Date(min(0)).toISOString());
  });

  test("the finalist intro starts its tournament's minutes before the final", () => {
    const ahead = final({}, { finalist_intro_minutes: 4 });
    expect(sessionPhase(ahead, min(-5), true)).toBeNull();
    expect(sessionPhase(ahead, min(-4), true)?.kind).toBe("finalists");
    expect(changesAt([ahead], min(-30))).toBe(min(-4));
    expect(phaseUntil({ kind: "finalists", l: ahead })).toBe(min(0));
    // The arc's start on the screens: the intro's window opens then.
    expect(phaseSince("finalists", ahead)).toBe(new Date(min(-4)).toISOString());
  });

  test("0 minutes: no finalist intro", () => {
    const ahead = final({}, { finalist_intro_minutes: 0 });
    expect(sessionPhase(ahead, min(-1), true)).toBeNull();
  });

  test("the last call holds until sign-up closes, the reveal 5 minutes", () => {
    const closes = new Date(min(-20));
    const call = final({ status: "registration_open", last_call_at: new Date(min(-50)), registration_closes_at: closes, is_final: false }); // prettier-ignore
    expect(phaseUntil({ kind: "last_call", l: call })).toBe(closes.getTime());
    const shown = final({ ...revealed, is_final: false });
    expect(phaseUntil({ kind: "reveal", l: shown })).toBe(min(5));
    expect(phaseUntil({ kind: "live", l: shown })).toBeNull();
  });
});
