// The lobby phase's limits (#1068): a lobby nobody runs, or nobody signed up for, must not hold
// the venue screen's hero all evening.
import { describe, expect, test } from "vitest";
import { LOBBY_HOLD_MS, changesAt, sessionPhase } from "../src/screen-phase.js";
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
    t: {},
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
