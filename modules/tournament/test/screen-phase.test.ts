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
