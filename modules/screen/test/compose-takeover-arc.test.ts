/**
 * The takeover arc of a timed moment (#1184, decision 2; frames r5-09a–d): the last call and the
 * finalist intro open full screen, drop to the hero or its box, and come back full screen for the
 * final stretch; a window no longer than both stays full screen. A bar inside each full-screen
 * stage drains over how long that stage stays (decision 3); the box stage has none.
 */
import { describe, expect, it } from "vitest";
import { arcStage, DEFAULT_HOLDS, holdsOf } from "../src/compose/arc.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import { tourneyChangeAt, tourneyClaim, withTourney } from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";

const T0 = Date.parse("2026-12-11T20:28:00Z");
const at = (s: number) => new Date(T0 + s * 1000);
const iso = (s: number) => at(s).toISOString();
const CLOSE = 30 * 60; // the last call: 22:28 → close 22:58
const HOLDS = { ...DEFAULT_HOLDS };

describe("the arc's stages", () => {
  it("opens full for 90 s, holds the box, then the last 5 min full", () => {
    const stage = (s: number) => arcStage(T0, T0 + CLOSE * 1000, at(s).getTime(), HOLDS);
    expect(stage(0)).toMatchObject({ full: true, stage: "opening", drain: { from: T0, until: T0 + 90_000 }, next: T0 + 90_000 }); // prettier-ignore
    expect(stage(89)).toMatchObject({ full: true, stage: "opening" });
    expect(stage(90)).toMatchObject({ full: false, stage: "box", drain: null, next: T0 + (CLOSE - 300) * 1000 }); // prettier-ignore
    expect(stage(CLOSE - 301)).toMatchObject({ full: false, stage: "box" });
    expect(stage(CLOSE - 300)).toMatchObject({ full: true, stage: "final", drain: { from: T0 + (CLOSE - 300) * 1000, until: T0 + CLOSE * 1000 }, next: T0 + CLOSE * 1000 }); // prettier-ignore
  });

  it("a window no longer than the opening and the final stretch stays full screen", () => {
    const until = T0 + 5 * 60_000;
    expect(arcStage(T0, until, at(0).getTime(), HOLDS)).toMatchObject({ full: true, stage: "final", drain: { from: T0, until } }); // prettier-ignore
    expect(arcStage(T0, until, at(200).getTime(), HOLDS)).toMatchObject({ full: true });
  });

  it("0 turns a stage off", () => {
    const noOpening = { ...HOLDS, openingMs: 0 };
    expect(arcStage(T0, T0 + CLOSE * 1000, T0, noOpening)).toMatchObject({ full: false, stage: "box" }); // prettier-ignore
    const noFinal = { ...HOLDS, finalMs: 0 };
    expect(arcStage(T0, T0 + CLOSE * 1000, at(CLOSE - 10).getTime(), noFinal)).toMatchObject({ full: false, stage: "box", next: null }); // prettier-ignore
    // A window shorter than the stage left: the bar starts full at the start and ends at the deadline.
    const short = T0 + 3 * 60_000;
    expect(arcStage(T0, short, T0, noOpening)).toMatchObject({ stage: "final", drain: { from: T0, until: short } }); // prettier-ignore
    const minute = T0 + 60_000;
    expect(arcStage(T0, minute, T0, noFinal)).toMatchObject({ stage: "opening", drain: { from: T0, until: minute }, next: minute }); // prettier-ignore
  });

  it("reads the event's settings, the defaults for a bad value", () => {
    const get = (values: Record<string, unknown>) => (key: string, fallback: unknown) => values[key] ?? fallback; // prettier-ignore
    expect(holdsOf(get({}))).toEqual(DEFAULT_HOLDS);
    expect(DEFAULT_HOLDS).toEqual({ milestoneMs: 60_000, popMs: 45_000, openingMs: 90_000, finalMs: 300_000, hotMs: 60_000 }); // prettier-ignore
    expect(holdsOf(get({ milestone_full_seconds: 30, photo_pop_seconds: 120, takeover_opening_seconds: 0, takeover_final_minutes: 15, hot_game_seconds: 90 }))).toEqual({ milestoneMs: 30_000, popMs: 120_000, openingMs: 0, finalMs: 900_000, hotMs: 90_000 }); // prettier-ignore
    expect(holdsOf(get({ photo_pop_seconds: 5, takeover_final_minutes: "x", hot_game_seconds: 5 }))).toMatchObject({ popMs: 45_000, finalMs: 300_000, hotMs: 60_000 }); // prettier-ignore
  });
});

const SESSION = {
  id: "ts_1",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: "2026-12-11T21:00:00Z",
  is_final: false,
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

function feed(kind: string, phase: Record<string, unknown>): TourneyFeed {
  return {
    phase: { kind, hype: "building", purpose: "tournament_session", session: SESSION, ...phase },
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    changes_at: null,
  };
}

const facts = (tourney: TourneyFeed, s: number, holds = HOLDS): ZoneFacts => ({
  now: at(s),
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  tourney,
  holds,
});

describe("the tournament's timed takeovers", () => {
  const lastCall = feed("last_call", { since: iso(0), until: iso(CLOSE), closes_at: iso(CLOSE), registered_count: 9, places: 16 }); // prettier-ignore

  it("the last call: full with its bar, then the hero, then the final stretch", () => {
    const open = tourneyClaim(facts(lastCall, 30));
    expect(open?.regions).toEqual(["full", "hero", "rail"]);
    expect(open?.content.drain).toEqual({ at: iso(90), end: iso(180), stage: "opening" });
    expect(open?.content.stage).toBe("opening");
    const box = tourneyClaim(facts(lastCall, 600));
    expect(box?.regions).toEqual(["hero", "rail"]);
    expect(box?.content.drain).toBeNull();
    const last = tourneyClaim(facts(lastCall, CLOSE - 100));
    expect(last?.regions).toEqual(["full", "hero", "rail"]);
    expect(last?.content.drain).toEqual({ at: iso(CLOSE), end: iso(CLOSE + 300), stage: "final" });
    // The chip of the final stretch (r5-09c).
    expect(last?.content.kicker).toBe("Last chance");
    expect(last?.content.over_text).toBe("Demo Game Warm-up · Demo Game Cup");
    expect(open?.content.kicker).toBe("Last call");
  });

  it("the full-screen stages are full screen: no header or ticker, the view's own clock (r5-09a, r5-09c)", () => {
    for (const s of [30, CLOSE - 100]) {
      const c = tourneyClaim(facts(lastCall, s));
      expect(c).toMatchObject({ keep_header: false, keep_ticker: false });
      expect(c?.content.head_clock).toBe(true);
    }
    const box = tourneyClaim(facts(lastCall, 600));
    expect(box).toMatchObject({ keep_header: true, keep_ticker: true });
    expect(box?.content.head_clock).toBeNull();
  });

  it("the final stretch lists every name already in, with the places left", () => {
    const everyone = ["Nova", "Kestrel", "Juno", "Pike"].map((name) => ({ name }));
    const lc = feed("last_call", { since: iso(0), until: iso(CLOSE), closes_at: iso(CLOSE), registered_count: 4, places: 16, already_in: everyone.slice(0, 3), already_more: 1, everyone }); // prettier-ignore
    const last = tourneyClaim(facts(lc, CLOSE - 100))?.content.last_call as Record<string, unknown>;
    expect(last.everyone).toEqual({
      count: 4,
      left_text: "12 places left of 16",
      size: "l",
      names: [
        { name: "Nova", initial: "N" },
        { name: "Kestrel", initial: "K" },
        { name: "Juno", initial: "J" },
        { name: "Pike", initial: "P" },
      ],
      more_text: null,
    });
    // The opening and the box keep the "Already in" row only.
    const open = tourneyClaim(facts(lc, 30))?.content.last_call as Record<string, unknown>;
    expect(open.everyone).toBeNull();
  });

  it('at 60 sign-ups the grid ends with "+ N more": only what fits at the type floor (#1286)', () => {
    const signed = (n: number) => {
      const everyone = Array.from({ length: n }, (_, i) => ({ name: `Player ${String(i + 1)}` }));
      const lc = feed("last_call", { since: iso(0), until: iso(CLOSE), closes_at: iso(CLOSE), registered_count: n, places: 64, everyone }); // prettier-ignore
      const call = tourneyClaim(facts(lc, CLOSE - 100))?.content.last_call as Record<string, unknown>; // prettier-ignore
      return call.everyone as { count: number; size: string; names: { name: string }[]; more_text: string | null }; // prettier-ignore
    };
    // Eight rows of six at the floor (tourney-arc.css): 46 names and the two cells of "+ 14 more".
    const sixty = signed(60);
    expect(sixty).toMatchObject({ count: 60, size: "s", more_text: "+ 14 more", left_text: "4 places left of 64" }); // prettier-ignore
    expect(sixty.names.map((n) => n.name)).toEqual(Array.from({ length: 46 }, (_, i) => `Player ${String(i + 1)}`)); // prettier-ignore
    // Up to eight full rows every name shows.
    expect(signed(48)).toMatchObject({ more_text: null });
    expect(signed(48).names).toHaveLength(48);
    expect(signed(49)).toMatchObject({ more_text: "+ 3 more" });
    expect(signed(49).names).toHaveLength(46);
  });

  it("the zone is built again at each stage's turn", () => {
    expect(tourneyChangeAt(facts(lastCall, 30))).toBe(T0 + 90_000);
    expect(tourneyChangeAt(facts(lastCall, 600))).toBe(T0 + (CLOSE - 300) * 1000);
  });

  it("plans no turn once the deadline has passed while the phase is still on (no rebuild loop)", () => {
    const intro = feed("finalists", { since: iso(0), until: iso(600), cards: [{ name: "Nova", initial: "N" }], card_seconds: 15 }); // prettier-ignore
    expect(tourneyChangeAt(facts(intro, 700))).toBeNull();
    expect(tourneyChangeAt(facts(lastCall, CLOSE + 60))).toBeNull();
    const short = feed("last_call", { since: iso(0), until: iso(300), closes_at: iso(300), registered_count: 9, places: 16 }); // prettier-ignore
    expect(tourneyChangeAt(facts(short, 400))).toBeNull();
    expect(tourneyChangeAt(facts(short, 100))).toBe(T0 + 300_000);
  });

  it("marks an announcement beside the story only beside the window's own box", () => {
    const moment = (id: string, over: Record<string, unknown>): Override => {
      const o = overrideOf({ id, kind: "block", zones: [], rank: 80, template: "announcement", starts_at: iso(100), ...over }); // prettier-ignore
      if (o === null) throw new Error(`bad override ${id}`);
      return o;
    };
    const note = moment("ov_info", { content: { title: "Lost a black headset?", body: "", level: "info" }, regions: ["rail", "ticker"] }); // prettier-ignore
    const here = moment("ov_here", { content: { title: "Pizza is here", body: "Order 2", level: "important", pizza_count: 3 }, regions: ["full"] }); // prettier-ignore
    // The finalist intro's box stage keeps the rotation's rank: Pizza is here and the crew's note
    // win their places, so each keeps its own look (the poster, the card).
    const intro = feed("finalists", { since: iso(0), until: iso(600), cards: [{ name: "Nova", initial: "N" }], card_seconds: 15 }); // prettier-ignore
    for (const o of withTourney([note, here], facts(intro, 200)).slice(0, 2)) {
      expect(o.content.beside_story, o.id).toBeUndefined();
      expect(o.content.posted_text, o.id).toBeUndefined();
    }
    // The last call's box is the window's: the note sits beside it as the frame's small card.
    const [beside] = withTourney([note], facts(lastCall, 600));
    expect(beside?.content.beside_story).toBe(true);
  });

  it("the finalist intro takes the same arc, its cards at the tournament's dwell", () => {
    const intro = feed("finalists", { since: iso(0), until: iso(600), cards: [{ name: "Nova", initial: "N" }], card_seconds: 15 }); // prettier-ignore
    expect(tourneyClaim(facts(intro, 10))?.regions).toEqual(["full", "hero", "rail"]);
    const box = tourneyClaim(facts(intro, 200));
    expect(box?.regions).toEqual(["hero", "rail"]);
    expect(box?.content.finalists).toMatchObject({ card_seconds: 15 });
    expect(tourneyClaim(facts(intro, 400))?.regions).toEqual(["full", "hero", "rail"]);
  });

  it("the champion's bar drains over its whole hold, under all four effects", () => {
    const champ = feed("champion", { since: iso(0), until: iso(600), card: { name: "Nova", initial: "N" } }); // prettier-ignore
    const c = tourneyClaim(facts(champ, 100));
    expect(c?.content.drain).toEqual({ at: iso(600), end: iso(1200), stage: "hold" });
    expect(c?.content.fx).toEqual({ kinds: "confetti-fireworks-streamers-sparkles", from: iso(0) });
    // The peak moment is full screen (r5-06): no header, no ticker, no clock.
    expect(c).toMatchObject({
      regions: ["full", "hero", "rail"],
      keep_header: false,
      keep_ticker: false,
    });
    expect(c?.content.head_clock).toBeNull();
  });

  it("the reveal's winner frame celebrates, then its effects stop (#1184)", () => {
    const sequence = [
      { frame: "winner", seconds: 8 },
      { frame: "awards", seconds: 8 },
    ];
    const reveal = feed("reveal", { since: iso(0), until: iso(300), sequence, results: [] });
    expect(tourneyClaim(facts(reveal, 3))?.content.fx).toEqual({ kinds: "confetti-sparkles", from: iso(0) }); // prettier-ignore
    expect(tourneyChangeAt(facts(reveal, 3))).toBe(T0 + 8000);
    expect(tourneyClaim(facts(reveal, 9))?.content.fx).toBeNull();
  });
});
