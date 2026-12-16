// The lobby phase's limits (#1068): a lobby nobody runs, or nobody signed up for, must not hold
// the venue screen's hero all evening.
import { describe, expect, test } from "vitest";
import {
  CHAMPION_HOLD_MS,
  FINALISTS_AHEAD_MS,
  LOBBY_HOLD_MS,
  changesAt,
  sessionPhase,
} from "../src/screen-phase.js";
import type { Loaded } from "../src/store.js";
import type { RegistrationRow } from "../src/types.js";

const START = new Date("2026-10-29T17:00:00Z");
const min = (m: number) => START.getTime() + m * 60_000;

const signUp = (user_id: string, state: RegistrationRow["state"] = "registered") =>
  ({ user_id, state }) as RegistrationRow;

/** A session whose lobby opened 15 minutes before its start, with the game master's steps done. */
function session(opts: { regs?: RegistrationRow[]; done?: string[] } = {}): Loaded {
  const steps = (opts.done ?? []).map((step) => ({ step, state: "done" }));
  return {
    s: {
      status: "registration_closed",
      is_final: false,
      starts_at: START,
      lobby_opened_at: new Date(min(-15)),
      rooms: { lobby: "room_1" },
      last_call_at: null,
      reveal: null,
      run: { state: "open", steps, matches: [] },
    },
    t: { settings: {} },
    registrations: opts.regs ?? [signUp("u_p1"), signUp("u_p2")],
    matches: [],
  } as unknown as Loaded;
}

describe("the lobby phase (#1068)", () => {
  test("holds the hero from the lobby's opening until start + 10 min", () => {
    expect(LOBBY_HOLD_MS).toBe(10 * 60_000);
    expect(sessionPhase(session(), min(-15), false)?.kind).toBe("lobby");
    expect(sessionPhase(session(), min(9), false)?.kind).toBe("lobby");
  });

  test("ends at start + 10 min while teams are not made: no phase then", () => {
    expect(sessionPhase(session(), min(10), false)).toBeNull();
    expect(sessionPhase(session(), min(300), false)).toBeNull();
  });

  test("teams made after the limit still take the hero", () => {
    expect(sessionPhase(session({ done: ["make_teams"] }), min(30), false)?.kind).toBe("teams");
  });

  test("a session with no sign-ups never shows its lobby", () => {
    expect(sessionPhase(session({ regs: [] }), min(-5), false)).toBeNull();
    // A player who can't make it is not a sign-up.
    const out = session({ regs: [signUp("u_p1", "cant_make_it")] });
    expect(sessionPhase(out, min(-5), false)).toBeNull();
  });

  test("changesAt names start + 10 min, so the screen reads again when the lobby ends", () => {
    expect(changesAt([session()], min(5))).toBe(min(10));
  });
});

// The product owner's defaults (#1183): the champion's moment and the finalist intro each hold
// the screens 10 minutes, not an hour.
describe("the final's phases (#1183)", () => {
  const final = (over: Record<string, unknown>): Loaded => {
    const l = session();
    return { ...l, s: { ...l.s, is_final: true, lobby_opened_at: null, rooms: {}, settings: { template: "ffa" }, ...over } } as unknown as Loaded; // prettier-ignore
  };

  test("the champion stays 10 minutes after the final's Score ready", () => {
    expect(CHAMPION_HOLD_MS).toBe(10 * 60_000);
    const done = final({ status: "finished", reveal: { at: new Date(min(0)).toISOString() } });
    expect(sessionPhase(done, min(9), true)?.kind).toBe("champion");
    expect(sessionPhase(done, min(10), true)?.kind).not.toBe("champion");
    expect(changesAt([done], min(6))).toBe(min(10));
  });

  test("the finalist intro starts 10 minutes before the final", () => {
    expect(FINALISTS_AHEAD_MS).toBe(10 * 60_000);
    const ahead = final({ status: "registration_closed", run: null });
    expect(sessionPhase(ahead, min(-11), true)).toBeNull();
    expect(sessionPhase(ahead, min(-10), true)?.kind).toBe("finalists");
  });

  // With the default 15-minute lobby the final's lobby is already open when the intro's window
  // starts: the intro still takes the hero until the start, then the lobby does.
  test("the finalist intro plays over the final's open lobby until the start", () => {
    const lobby = final({ status: "registration_closed", lobby_opened_at: new Date(min(-15)), rooms: { lobby: "room_1" } }); // prettier-ignore
    expect(sessionPhase(lobby, min(-12), true)?.kind).toBe("lobby");
    expect(sessionPhase(lobby, min(-7), true)?.kind).toBe("finalists");
    expect(sessionPhase(lobby, min(1), true)?.kind).toBe("lobby");
    // The screens read again at the start, when the intro hands over to the lobby.
    expect(changesAt([lobby], min(-7))).toBe(min(0));
  });
});

// Recurring finding #1223: a phase boundary `sessionPhase` uses but `changesAt` does not list
// leaves the screen on a stale phase until some event happens to come (#1220: the finalist intro
// outstayed the final's start). Every phase change by the clock alone must have its wake-up.
describe("every phase change has a wake-up in changesAt (#1225)", () => {
  const MIN = 60_000;
  const at = (m: number, s = 0) => new Date(min(m) + s * 1000);
  type Over = Record<string, unknown>;
  const build = (over: Over, run: Over | null = { state: "open", steps: [], matches: [] }) => {
    const l = session();
    const s = { ...l.s, run, settings: { template: "ffa" }, ...over };
    return { ...l, s } as unknown as Loaded;
  };
  const step = (...names: string[]) => ({ state: "open", steps: names.map((n) => ({ step: n, state: "done" })), matches: [] }); // prettier-ignore
  const noLobby = { lobby_opened_at: null, rooms: {} };
  const lobbyAt = (m: number) => ({ lobby_opened_at: at(m), rooms: { lobby: "room_1" } });
  const final = (over: Over) => build({ is_final: true, ...noLobby, ...over }, null);
  const finished = (when: Date, over: Over = {}) =>
    build({ status: "finished", reveal: { at: when.toISOString(), results: [{}, {}, {}] }, ...over }, null); // prettier-ignore
  // A bracket mid-run: round 1's match m1 scored and revealed, so the bracket is back after its run.
  const bracket = (when: Date, round: number, awards: unknown[] = []) => {
    const matches = [
      { id: "m1", round, state: "scored", games: [] },
      { id: "m2", round, state: "playing", games: [] },
    ];
    const run = { state: "locked", steps: [], matches, rounds: [{ number: 3 }], format: null };
    const reveal = { at: when.toISOString(), match_id: "m1", awards, results: [{}, {}] };
    return build({ settings: { template: "single_elimination" }, reveal }, run);
  };

  /** The sessions of an evening, each with whether its tournament confirmed the finalists. */
  const evening: [string, Loaded, boolean][] = [
    ["solo, lobby opened 15 min ahead (default)", build(lobbyAt(-15)), false],
    ["solo, lobby opened at the start (lobby_minutes 0)", build(lobbyAt(0)), false],
    ["solo, lobby opened 2 h ahead (lobby_minutes 120)", build(lobbyAt(-120)), false],
    ["solo, nobody signed up", { ...build(lobbyAt(-15)), registrations: [] }, false],
    ["solo, last call", build({ status: "registration_open", ...noLobby, last_call_at: at(-60) }), false], // prettier-ignore
    ["solo, teams made", build(lobbyAt(-15), step("make_teams")), false],
    ["solo, match called", build(lobbyAt(-15), step("make_teams", "announce")), false],
    ["solo, live", build({}, { state: "locked", steps: [], matches: [{ id: "m1", round: 1, state: "playing" }] }), false], // prettier-ignore
    ["solo, scoring", build({}, { state: "locked", steps: [], matches: [{ id: "m1", round: 1, state: "scoring" }] }), false], // prettier-ignore
    ["solo, finished on the minute", finished(at(60)), false],
    ["solo, finished off the minute", finished(at(60, 27)), false],
    ["bracket, early round revealed (12 s)", bracket(at(40, 30), 1), false],
    ["bracket, early round with awards", bracket(at(40, 50), 1, [{}]), false],
    ["bracket, semi-final revealed", bracket(at(70, 5), 2, [{}]), true],
    ["final, finalists, lobby not open", final({}), true],
    ["final, finalists, lobby 15 min ahead (default)", final(lobbyAt(-15)), true],
    ["final, finalists, lobby 5 min ahead", final(lobbyAt(-5)), true],
    ["final, finalists, lobby at the start", final(lobbyAt(0)), true],
    ["final, finalists, starts off the minute", final({ starts_at: at(0, 30), ...lobbyAt(-15) }), true], // prettier-ignore
    ["final, finalists not confirmed", final(lobbyAt(-15)), false],
    ["final, finished", final({ status: "finished", reveal: { at: at(150).toISOString() } }), true],
    ["final, finished off the minute", final({ status: "finished", reveal: { at: at(150, 41).toISOString() } }), true], // prettier-ignore
    ["cancelled", build({ status: "cancelled" }), false],
  ];

  const kindAt = (l: Loaded, t: number, ready: boolean) => sessionPhase(l, t, ready)?.kind ?? null;

  /** The phase changes between two reads a minute apart that the earlier read names no wake-up for. */
  function missed(wakeUp: typeof changesAt, from = min(-180), to = min(300)): string[] {
    const out: string[] = [];
    for (const [name, l, ready] of evening)
      for (let t = from; t < to; t += MIN) {
        const [before, after] = [kindAt(l, t, ready), kindAt(l, t + MIN, ready)];
        if (before === after) continue;
        const next = wakeUp([l], t);
        if (next === null || next > t + MIN)
          out.push(`${name}: ${String(before)} → ${String(after)} after ${new Date(t).toISOString()}, wake-up ${next === null ? "none" : new Date(next).toISOString()}`); // prettier-ignore
      }
    return out;
  }

  test("each phase change names a wake-up within the minute it happens in", () => {
    expect(missed(changesAt)).toEqual([]);
    // Reads off the minute see the same boundaries from the other side.
    expect(missed(changesAt, min(-180) + 29_500)).toEqual([]);
  });

  // The test's own teeth: changesAt as it was before #1220, without the start, must fail it.
  test("a changesAt without the start misses the finalist intro's hand-over", () => {
    const starts = new Set(evening.map(([, l]) => new Date(l.s.starts_at).getTime()));
    const withoutStart: typeof changesAt = (sessions, now) => {
      const next = changesAt(sessions, now);
      return next !== null && starts.has(next) ? changesAt(sessions, next) : next;
    };
    expect(missed(withoutStart)).toContain(
      `final, finalists, lobby 15 min ahead (default): finalists → lobby after ${at(-1).toISOString()}, wake-up ${at(10).toISOString()}`,
    );
  });

  test("every phase shows at some minute of the evening with the default settings", () => {
    const shown = new Set<string | null>();
    for (const [, l, ready] of evening)
      for (let t = min(-180); t < min(300); t += MIN) shown.add(kindAt(l, t, ready));
    const kinds = ["champion", "reveal", "scoring", "live", "called", "teams", "lobby", "finalists", "last_call"]; // prettier-ignore
    expect(kinds.filter((k) => !shown.has(k))).toEqual([]);
  });
});
