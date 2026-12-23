// #1539: a hold set longer than the gap to the next session keeps the hero by the contract's phase
// order (contracts/tournament.md, The screens' read): a result above a live bracket, a lobby above
// the finalist intro. The ranges allow it (TIMINGS); the order is fixed, not the gap's.
import { describe, expect, test } from "vitest";
import { pick, sessionPhase } from "../src/screen-phase.js";
import type { Loaded } from "../src/store.js";

const START = new Date("2026-10-29T17:00:00Z");
const min = (m: number) => START.getTime() + m * 60_000;

/** A session starting at START with its lobby open and two sign-ups, `s` and `settings` over it. */
function session(settings: Record<string, number>, s: Record<string, unknown>): Loaded {
  return {
    s: {
      status: "registration_closed",
      is_final: false,
      starts_at: START,
      lobby_opened_at: new Date(min(-15)),
      rooms: { lobby: "room_1" },
      last_call_at: null,
      reveal: null,
      settings: {},
      run: { state: "open", steps: [], matches: [] },
      ...s,
    },
    t: { settings },
    registrations: [
      { user_id: "u_p1", state: "registered" },
      { user_id: "u_p2", state: "registered" },
    ],
    matches: [],
  } as unknown as Loaded;
}

/** The phase that owns the hero at `now`, as "<kind> <index of its session>". */
function heroAt(sessions: Loaded[], now: number): string | null {
  const won = pick(sessions.map((l) => sessionPhase(l, now, true)).filter((c) => c !== null));
  return won === null ? null : `${won.kind} ${String(sessions.indexOf(won.l))}`;
}

describe("a long hold keeps the hero by the phase order", () => {
  test("a 30-minute reveal holds over the next session's live bracket until it ends", () => {
    const scored = session(
      { reveal_minutes: 30 },
      { status: "finished", reveal: { at: new Date(min(0)).toISOString() } },
    );
    const bracket = session(
      {},
      {
        status: "running",
        starts_at: new Date(min(5)),
        settings: { template: "single_elimination" },
        run: { state: "locked", steps: [], matches: [], rounds: [] },
      },
    );
    expect(heroAt([scored, bracket], min(29))).toBe("reveal 0");
    expect(heroAt([scored, bracket], min(30))).toBe("live 1");
  });

  test("a 60-minute lobby hold holds over the final's finalist intro until it ends", () => {
    const lobby = session({ lobby_hold_minutes: 60 }, {});
    const final = session(
      {},
      { is_final: true, starts_at: new Date(min(40)), lobby_opened_at: null, rooms: {} },
    );
    expect(heroAt([lobby, final], min(35))).toBe("lobby 0");
    expect(heroAt([lobby, final], min(60))).toBe("finalists 1");
  });
});
