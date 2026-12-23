// The lobby phase's limits (#1068): a lobby nobody runs, or nobody signed up for, must not hold
// the venue screen's hero all evening.
import { describe, expect, test } from "vitest";
import { changesAt, pick, sessionPhase } from "../src/screen-phase.js";
import type { Loaded } from "../src/store.js";
import { DEFAULT_TIMINGS } from "../src/timings.js";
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
    expect(DEFAULT_TIMINGS.lobby_hold_minutes).toBe(10);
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
    expect(DEFAULT_TIMINGS.champion_minutes).toBe(10);
    const done = final({ status: "finished", reveal: { at: new Date(min(0)).toISOString() } });
    expect(sessionPhase(done, min(9), true)?.kind).toBe("champion");
    expect(sessionPhase(done, min(10), true)?.kind).not.toBe("champion");
    expect(changesAt([done], min(6))).toBe(min(10));
  });

  test("the finalist intro starts 10 minutes before the final", () => {
    expect(DEFAULT_TIMINGS.finalist_intro_minutes).toBe(10);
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

// Recurring finding #1234: a phase coming back after a later one (the final's reveal after a short
// champion hold, #1227) or one that never shows with some settings (the finalist intro inside the
// final's open lobby, #1220). The timings are settings with ranges, so each session's evening runs
// with every setting at its minimum, default and maximum (settings.ts), all combined.
describe("the phases run forwards for every timing setting (#1237)", () => {
  const RANGES = {
    champion_minutes: [1, 10, 60],
    finalist_intro_minutes: [0, 10, 60],
    finalist_card_seconds: [5, 10, 60],
    lobby_minutes: [0, 15, 120],
    last_call_minutes: [0, 30, 240],
  };
  type Timings = Record<keyof typeof RANGES, number>;
  const GRID = Object.entries(RANGES).reduce<Timings[]>(
    (acc, [key, values]) => acc.flatMap((t) => values.map((v) => ({ ...t, [key]: v }))),
    [{} as Timings],
  );
  const DEFAULTS = Object.fromEntries(Object.entries(RANGES).map(([k, v]) => [k, v[1]])) as Timings; // prettier-ignore

  type Over = Record<string, unknown>;
  type Steps = [number, Over][];
  const iso = (m: number) => new Date(min(m)).toISOString();
  /** Sign-up closes 10 minutes before the start; a final has no sign-up, its finalists play. */
  const CLOSE = -10;
  // The schedule (schedule.ts): the last call goes out last_call_minutes before the close (none at
  // 0: the close comes first) and the lobby opens lobby_minutes before the start.
  const schedule = (t: Timings, signUp: boolean): Steps => [
    ...(signUp && t.last_call_minutes > 0 ? [[CLOSE - t.last_call_minutes, { last_call_at: iso(CLOSE - t.last_call_minutes) }] as [number, Over]] : []), // prettier-ignore
    ...(signUp ? [[CLOSE, { status: "registration_closed" }] as [number, Over]] : []),
    [-t.lobby_minutes, { lobby_opened_at: iso(-t.lobby_minutes), rooms: { lobby: "room_1" } }],
  ];
  // The game master's buttons, the same minutes at every setting.
  const steps = (names: string[]) => ({ state: "open", steps: names.map((step) => ({ step, state: "done" })), matches: [] }); // prettier-ignore
  const buttons: Steps = [
    [2, { run: steps(["make_teams"]) }],
    [4, { run: steps(["make_teams", "announce"]) }],
  ];
  const heat: Steps = [
    ...buttons,
    [
      6,
      { run: { state: "locked", steps: [], matches: [{ id: "m1", round: 1, state: "playing" }] } },
    ],
    [40, { run: { state: "locked", steps: [], matches: [{ id: "m1", round: 1, state: "scoring" }] } }], // prettier-ignore
    [45, { status: "finished", reveal: { at: iso(45), results: [{}, {}, {}] } }],
  ];
  // Four sides: round 1's two matches scored and revealed one by one, then the bracket's final.
  const bracketRun = (...states: string[]) => ({
    state: "locked",
    steps: [],
    format: null,
    rounds: [
      { number: 1, match_ids: ["m1", "m2"] },
      { number: 2, match_ids: ["m3"] },
    ],
    matches: states.map((state, i) => ({ id: `m${i + 1}`, round: i < 2 ? 1 : 2, state, games: [] })), // prettier-ignore
  });
  const revealOf = (m: number, match_id: string) => ({ at: iso(m), match_id, awards: [], results: [{}, {}] }); // prettier-ignore
  const bracket: Steps = [
    ...buttons,
    [6, { run: bracketRun("playing", "playing") }],
    [20, { run: bracketRun("scoring", "playing") }],
    [22, { run: bracketRun("scored", "playing"), reveal: revealOf(22, "m1") }],
    [24, { run: bracketRun("scored", "scoring") }],
    [26, { run: bracketRun("scored", "scored", "playing"), reveal: revealOf(26, "m2") }],
    [50, { run: bracketRun("scored", "scored", "scoring") }],
    [55, { status: "finished", reveal: revealOf(55, "m3") }],
  ];

  interface Script {
    name: string;
    final: boolean;
    template: string;
    signUp: boolean;
    game: Steps;
    /** The phases it shows at any setting, besides the last call and the finalists. */
    kinds: string[];
  }
  const played = ["lobby", "teams", "called", "live", "scoring"];
  const SCRIPTS: Script[] = [
    { name: "solo heat", final: false, template: "ffa", signUp: true, game: heat, kinds: [...played, "reveal"] }, // prettier-ignore
    { name: "bracket", final: false, template: "single_elimination", signUp: true, game: bracket, kinds: [...played, "reveal"] }, // prettier-ignore
    { name: "the final with finalists", final: true, template: "ffa", signUp: false, game: heat, kinds: [...played, "champion"] }, // prettier-ignore
    { name: "the final, a bracket", final: true, template: "single_elimination", signUp: false, game: bracket, kinds: [...played, "champion"] }, // prettier-ignore
    { name: "a lobby nobody runs", final: false, template: "ffa", signUp: true, game: [], kinds: ["lobby"] }, // prettier-ignore
  ];

  /** The phases the settings allow: an open lobby has the hero over the last call (#1068). */
  const allowed = (sc: Script, t: Timings) => [
    ...sc.kinds,
    ...(sc.signUp && t.last_call_minutes > 0 && CLOSE - t.last_call_minutes < -t.lobby_minutes ? ["last_call"] : []), // prettier-ignore
    ...(sc.final && t.finalist_intro_minutes > 0 ? ["finalists"] : []),
  ];

  /** The session at each minute of the evening: the base with every step due by then. */
  function* evening(sc: Script, t: Timings): Generator<[number, Loaded]> {
    const due = [...schedule(t, sc.signUp), ...sc.game].sort((a, b) => a[0] - b[0]);
    let s: Over = {
      status: sc.signUp ? "registration_open" : "registration_closed",
      is_final: sc.final,
      starts_at: START,
      registration_closes_at: new Date(min(CLOSE)),
      registration_reopened_until: null,
      lobby_opened_at: null,
      rooms: {},
      last_call_at: null,
      reveal: null,
      run: steps([]),
      settings: { template: sc.template },
    };
    for (let m = -300; m < 150; m++) {
      for (let next = due[0]; next !== undefined && next[0] <= m; next = due[0]) {
        due.shift();
        s = { ...s, ...next[1] };
      }
      const registrations = [signUp("u_p1"), signUp("u_p2")];
      yield [min(m), { s, t: { settings: t }, registrations, matches: [] } as unknown as Loaded];
    }
  }

  // The flow's order. The lobby is in it twice: the final's intro plays over its open lobby until
  // the start and hands back to it then (#1183, #1220). A bracket's reveal between its rounds plays
  // over the bracket (#1090), so its matches' live, scoring and reveal are one stage.
  const FLOW = ["last_call", "lobby", "finalists", "lobby after the start", "teams", "called", "playing", "reveal", "champion"]; // prettier-ignore
  const stageOf = (kind: string, l: Loaded, now: number) => {
    if (kind === "lobby") return now < START.getTime() ? "lobby" : "lobby after the start";
    if (kind === "live" || kind === "scoring") return "playing";
    return kind === "reveal" && l.s.status !== "finished" ? "playing" : kind;
  };
  const label = (t: Timings) =>
    `champion ${t.champion_minutes}, intro ${t.finalist_intro_minutes}, card ${t.finalist_card_seconds}, lobby ${t.lobby_minutes}, last call ${t.last_call_minutes}`; // prettier-ignore
  const minute = (now: number) => (now - START.getTime()) / 60_000;

  /** Each evening's first step backwards in the flow, and the allowed phases it never showed. */
  function check(phase: typeof sessionPhase, grid: Timings[]) {
    const backwards: string[] = [];
    const missing: string[] = [];
    for (const t of grid)
      for (const sc of SCRIPTS) {
        const shown = new Set<string>();
        let latest = -1;
        let back: string | null = null;
        for (const [now, l] of evening(sc, t)) {
          const c = phase(l, now, sc.final);
          if (c === null) continue;
          shown.add(c.kind);
          const stage = stageOf(c.kind, l, now);
          const rank = FLOW.indexOf(stage);
          back ??= rank < latest ? `${stage} after ${FLOW[latest]} at minute ${minute(now)}` : null;
          latest = Math.max(latest, rank);
        }
        if (back !== null) backwards.push(`${sc.name} (${label(t)}): ${back}`);
        const never = allowed(sc, t).filter((k) => !shown.has(k));
        if (never.length > 0) missing.push(`${sc.name} (${label(t)}): never ${never.join(", ")}`);
      }
    return { backwards, missing };
  }

  test("the grid holds each setting's minimum, default and maximum, combined", () => {
    expect(GRID).toHaveLength(3 ** 5);
    expect(GRID).toContainEqual(DEFAULTS);
  });

  test("every evening runs forwards and shows each phase its settings allow", () => {
    expect(check(sessionPhase, GRID)).toEqual({ backwards: [], missing: [] });
  });

  // The test's own teeth: sessionPhase with #1227's champion fix undone, where the final's reveal
  // still holds its 5 minutes once a shorter champion hold has ended.
  test("a reveal back after a 3-minute champion fails it", () => {
    const beforeFix: typeof sessionPhase = (l, now, ready) => {
      const c = sessionPhase(l, now, ready);
      const ended = new Date((l.s.reveal as { at?: string } | null)?.at ?? NaN).getTime();
      const held =
        l.s.status === "finished" && now - ended < DEFAULT_TIMINGS.reveal_minutes * 60_000;
      return c === null && held ? { kind: "reveal", l } : c;
    };
    const short = { ...DEFAULTS, champion_minutes: 3 };
    expect(check(beforeFix, [short]).backwards).toEqual([
      `the final with finalists (${label(short)}): reveal after champion at minute 48`,
      `the final, a bracket (${label(short)}): reveal after champion at minute 58`,
    ]);
    expect(check(beforeFix, GRID).backwards).not.toEqual([]);
  });
});

// #1539: a hold set longer than the gap to the next session keeps the hero by the contract's phase
// order (contracts/tournament.md, The screens' read): a result above a live bracket, a lobby above
// the finalist intro. The ranges allow it (TIMINGS); the order is fixed, not the gap's.
describe("a long hold keeps the hero by the phase order", () => {
  const ofTimes = (l: Loaded, settings: Record<string, number>, s: Record<string, unknown>) =>
    ({ ...l, s: { ...l.s, ...s }, t: { settings } }) as unknown as Loaded;
  const phaseAt = (sessions: Loaded[], now: number) => {
    const all = sessions.map((l) => sessionPhase(l, now, true));
    const won = pick(all.filter((c) => c !== null));
    return won === null ? null : `${won.kind} ${String(sessions.indexOf(won.l))}`;
  };

  test("a 30-minute reveal holds over the next session's live bracket until it ends", () => {
    const scored = ofTimes(session(), { reveal_minutes: 30 }, {
      status: "finished",
      reveal: { at: new Date(min(0)).toISOString() },
    }); // prettier-ignore
    const bracket = ofTimes(session(), {}, {
      status: "running",
      starts_at: new Date(min(5)),
      settings: { template: "single_elimination" },
      run: { state: "locked", steps: [], matches: [], rounds: [] },
    }); // prettier-ignore
    expect(phaseAt([scored, bracket], min(29))).toBe("reveal 0");
    expect(phaseAt([scored, bracket], min(30))).toBe("live 1");
  });

  test("a 60-minute lobby hold holds over the final's finalist intro until it ends", () => {
    const lobby = ofTimes(session(), { lobby_hold_minutes: 60 }, {});
    const final = ofTimes(session(), {}, {
      is_final: true,
      starts_at: new Date(min(40)),
      lobby_opened_at: null,
      rooms: {},
    }); // prettier-ignore
    expect(phaseAt([lobby, final], min(35))).toBe("lobby 0");
    expect(phaseAt([lobby, final], min(60))).toBe("finalists 1");
  });
});
