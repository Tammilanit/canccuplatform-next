/**
 * The tournament owns the screen in its window (#1089, PO rule 1; frames r2-01a-takeover and
 * r2-01-rules-a-takeover): from last call to recap no countdown or other story holds the hero, the
 * hottest phases open on the whole zone for their first minute, and an announcement or a food
 * update gets a small box beside the story (decision q1 B).
 */
import { describe, expect, it } from "vitest";
import type { BuildInput } from "../src/compose/build.js";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { placeZone } from "../src/compose/zone-claims.js";
import { foodClaim } from "../src/compose/food-view.js";
import { tourneyChangeAt, tourneyClaim, withTourney } from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { DEFAULT_TIMES } from "../src/compose/times.js";

const NOW = new Date("2026-12-11T20:57:00Z");
const ago = (s: number) => new Date(NOW.getTime() - s * 1000).toISOString();
const SESSION = {
  id: "ts_1",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: "2026-12-11T21:00:00Z",
  is_final: false,
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

function feed(kind: string, sinceSeconds: number | null): TourneyFeed {
  return {
    phase: {
      kind,
      hype: "live",
      purpose: "tournament_session",
      session: SESSION,
      since: sinceSeconds === null ? null : ago(sinceSeconds),
      present: [],
      missing: [{ name: "Pike" }],
    },
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    changes_at: null,
  };
}

function facts(tourney: TourneyFeed): ZoneFacts {
  return {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney,
    // The bot's games, for Playing now on the Pulse rail.
    playing: { games: [{ name: "Demo Quest", count: 5 }], others: 0 },
  };
}

function moment(id: string, over: Record<string, unknown>): Override {
  const o = overrideOf({
    id,
    kind: "block",
    zones: [],
    rank: 60,
    template: "countdown",
    content: { title: "Demo Game Warm-up", target_at: SESSION.starts_at },
    starts_at: ago(30),
    regions: ["hero", "rail"],
    ...over,
  });
  if (o === null) throw new Error(`bad override ${id}`);
  return o;
}

/** A Moments countdown for the session (a storyboard, rank 60). */
const countdown = () => moment("ov_countdown", {});
/** An Info announcement: the rail, then the ticker. */
const info = () =>
  moment("ov_info", {
    rank: 80,
    template: "announcement",
    content: { title: "Lost a black headset?", body: "", level: "info", starts_at: ago(30) },
    regions: ["rail", "ticker"],
  });
/** An Important announcement: the hero first (contracts/moments.md, Levels). */
const important = () =>
  moment("ov_important", {
    rank: 80,
    template: "announcement",
    content: { title: "Doors close soon", body: "", level: "important", starts_at: ago(30) },
    regions: ["hero", "full", "rail", "ticker"],
  });
/** A food update from the pizza rule. */
const food = () =>
  moment("ov_food", {
    rank: 55,
    template: "pizza_placed",
    source: { module: "pizza", event_id: null, ref: "o_2" },
    content: { title: "Pizza order 2", state: "placed" },
    regions: ["hero", "venue_rail", "ticker"],
  });
const emergency = () =>
  moment("ov_emergency", {
    rank: 100,
    kind: "takeover",
    template: "announcement",
    content: { title: "Please leave the hall", body: "", level: "emergency", starts_at: ago(5) },
    regions: ["full"],
  });

function place(
  layoutId: string,
  tourney: TourneyFeed,
  others: Override[],
  extra: Partial<ZoneFacts> = {},
) {
  // prettier-ignore
  const f = { ...facts(tourney), ...extra };
  const input: Omit<BuildInput, "showcase"> = {
    zone: { key: "main", layoutId, regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: f,
  };
  const view = placeZone(
    input,
    withTourney(
      others.map((o) => foodClaim(o, f)),
      f,
    ),
    true,
  );
  const roleOf = (id: string) => view.placed.find((p) => p.override_id === id)?.role ?? null;
  const shown = (id: string) => roleOf(id) !== null && !view.hidden.includes(id);
  return { view, roleOf, shown, story: `tournament:ts_1:${String(tourney.phase?.kind)}` };
}

describe("the tournament's window owns the hero (#1089)", () => {
  it("outranks a Moments countdown and every story in the window, below the emergency", () => {
    const claim = tourneyClaim(facts(feed("lobby", 120)));
    expect(claim?.rank).toBeGreaterThan(80);
    expect(claim?.rank).toBeLessThan(100);
    // Between sessions the race keeps the rotation's rank: a story may still take the hero.
    expect(tourneyClaim(facts(feed("race", null)))?.rank).toBe(50);
  });

  it("keeps the rotation's rank after the reveal: the finalists and the champion are no window", () => {
    // The reveal's recap ends the window (#1090): it outranks Moments as the phases before it.
    expect(tourneyClaim(facts(feed("reveal", 20)), [info()])?.rank).toBe(85);
    for (const kind of ["finalists", "champion"]) {
      const claim = tourneyClaim(facts(feed(kind, 20)), [info()]);
      expect(claim?.rank).toBe(50);
      // The champion is full screen first (#1184, r5-06); the finalists' place is the arc's.
      expect(claim?.regions).toEqual(["full", "hero", "rail"]);
      expect(claim?.main_hero).toBe(false);
    }
  });

  it("keeps a countdown for the session out of the hero on Dashboard: the story takes the zone", () => {
    const { roleOf, shown, story } = place("dashboard", feed("last_call", 600), [countdown()]);
    expect(roleOf(story)).toBe("full");
    expect(shown("ov_countdown")).toBe(false);
  });

  it("shrinks to the hero with the announcement in a small box beside it (q1 B)", () => {
    const { roleOf, shown, story } = place("dashboard", feed("lobby", 120), [info(), countdown()]);
    expect(roleOf(story)).toBe("hero");
    expect(roleOf("ov_info")).toBe("rail");
    expect(shown("ov_info")).toBe(true);
    expect(shown("ov_countdown")).toBe(false);
  });

  it("draws an announcement beside the story as the frame's card: who sent it and when (r2-01a)", () => {
    const f = facts(feed("lobby", 120));
    const [note] = withTourney([info()], f);
    expect(note?.content).toMatchObject({ beside_story: true });
    expect(note?.content.posted_text).toMatch(/^from the crew · \d\d:\d\d$/);
    // On the whole stage (a hot phase) nothing sits beside the story: the announcement is its own.
    const [alone] = withTourney([info()], facts(feed("lobby", 20)));
    expect(alone?.content.beside_story).toBeUndefined();
    // The footage spotlight between sessions is no story with a box beside it: an announcement
    // keeps its own look, art, details and all.
    const shot = { id: "ft_1", kind: "photo", url: "/api/tournament/footage/ft_1/file", muted: true, volume: 0, name: "Nova", tagged: [] }; // prettier-ignore
    const between: TourneyFeed = { ...feed("lobby", null), phase: null, footage_spotlight: shot };
    for (const o of withTourney([info(), important()], facts(between)).slice(0, 2)) {
      expect(o.content.beside_story).toBeUndefined();
      expect(o.content.posted_text).toBeUndefined();
    }
  });

  it("gives an Important announcement and a food update the boxes beside the story, never the hero", () => {
    const { roleOf, shown, story } = place("dashboard", feed("live", null), [important(), food()]);
    expect(roleOf(story)).toBe("hero");
    expect(roleOf("ov_important")).not.toBe("hero");
    expect(shown("ov_important")).toBe(true);
    expect(roleOf("ov_food")).not.toBe("hero");
  });

  it("opens a hot phase on the whole zone for its first minute, then shrinks beside an announcement", () => {
    for (const kind of ["lobby", "teams", "called"]) {
      const first = place("dashboard", feed(kind, 20), [info()]);
      expect(first.roleOf(first.story)).toBe("full");
      expect(first.shown("ov_info")).toBe(false);
      const later = place("dashboard", feed(kind, 61), [info()]);
      expect(later.roleOf(later.story)).toBe("hero");
    }
    // The last call is not a hot phase: it makes room for the announcement at once.
    const lastCall = place("dashboard", feed("last_call", 20), [info()]);
    expect(lastCall.roleOf(lastCall.story)).toBe("hero");
  });

  it("steps the champion and the finalist intro's full stages down under a higher claim (#1184)", () => {
    // An Info announcement in the rail during the champion's hold: the champion takes the hero.
    const champ = place("dashboard", feed("champion", 20), [info()]);
    expect(champ.roleOf(champ.story)).toBe("hero");
    expect(champ.shown(champ.story)).toBe(true);
    expect(champ.shown("ov_info")).toBe(true);
    // Alone it keeps the whole screen.
    const alone = place("dashboard", feed("champion", 20), []);
    expect(alone.roleOf(alone.story)).toBe("full");
    // A Moments moment in the hero during the intro's opening and its final stretch: the rail.
    const spot = moment("ov_spot", { rank: 70, template: "standings", content: { title: "Standings" }, regions: ["hero"] }); // prettier-ignore
    const base = feed("finalists", 10).phase;
    if (base === null) throw new Error("no phase");
    const until = new Date(NOW.getTime() + 590_000).toISOString();
    const intro: TourneyFeed = { ...feed("finalists", 10), phase: { ...base, until, cards: [{ name: "Nova", initial: "N" }], card_seconds: 15 } }; // prettier-ignore
    expect(tourneyClaim(facts(intro))?.keep_header).toBe(false);
    const opening = place("dashboard", intro, [spot]);
    expect(opening.roleOf("ov_spot")).toBe("hero");
    expect(opening.roleOf(opening.story)).toBe("rail");
    expect(opening.shown(opening.story)).toBe(true);
    const near = new Date(NOW.getTime() + 120_000).toISOString();
    const last: TourneyFeed = { ...intro, phase: { ...base, until: near } };
    const stretch = place("dashboard", last, [spot]);
    expect(stretch.roleOf(stretch.story)).toBe("rail");
  });

  it("places a food order's last call beside a live story in its full-screen stage (#1184)", () => {
    const closes = new Date(NOW.getTime() + 270_000).toISOString();
    const content = { title: "Last call", stage: "last_call", state: "open", seq: 2, pizzeria_name: "Demo Pizzeria", closes_at: closes }; // prettier-ignore
    const call = moment("ov_last", { rank: 80, template: "pizza_placed", source: { module: "pizza", event_id: null, ref: "po_1" }, content, regions: ["hero", "venue_rail", "ticker"] }); // prettier-ignore
    const food = { food: { orders: [], names: true } };
    // A 5-minute last call is full screen to its close; the story outranks it, so it sits beside.
    const { roleOf, shown, story } = place("dashboard", feed("live", null), [call], food);
    expect(roleOf(story)).toBe("hero");
    expect(roleOf("ov_last")).not.toBeNull();
    expect(shown("ov_last")).toBe(true);
    // Pizza is here only takes the full screen: it never shrinks the story to make room it cannot use.
    const here = moment("ov_here", { rank: 80, template: "announcement", source: { module: "pizza", event_id: null, ref: "po_1" }, content: { title: "Pizza is here", body: "", level: "important", pizza_count: 3 }, regions: ["full"] }); // prettier-ignore
    const alone = place("dashboard", feed("live", null), [here], food);
    expect(alone.roleOf(alone.story)).toBe("full");
  });

  it("builds the zone again when the hot phase's first minute ends", () => {
    expect(tourneyChangeAt(facts(feed("teams", 20)))).toBe(NOW.getTime() + 40_000);
    expect(tourneyChangeAt(facts(feed("teams", 90)))).toBeNull();
  });

  it("holds the whole zone for the event's tourney_hot_seconds when set (#1486); 0: never", () => {
    const times = (tourney_hot_seconds: number) => ({ times: { ...DEFAULT_TIMES, tourney_hot_seconds } }); // prettier-ignore
    const longer = place("dashboard", feed("lobby", 90), [info()], times(120));
    expect(longer.roleOf(longer.story)).toBe("full");
    expect(tourneyChangeAt({ ...facts(feed("teams", 20)), ...times(120) })).toBe(NOW.getTime() + 100_000); // prettier-ignore
    const off = place("dashboard", feed("lobby", 0), [info()], times(0));
    expect(off.roleOf(off.story)).toBe("hero");
  });

  it("still yields the whole screen to the emergency", () => {
    const { roleOf, shown, story } = place("dashboard", feed("lobby", 20), [emergency()]);
    expect(roleOf("ov_emergency")).toBe("full");
    expect(shown(story)).toBe(false);
  });

  it("plays the story at the Pulse hero's size, with Playing now on the rail (r2-10d)", () => {
    const { view, roleOf, story } = place("pulse", feed("live", null), []);
    expect(roleOf(story)).toBe("hero");
    // A countdown for the session never takes the hero from it there either.
    expect(place("pulse", feed("live", null), [countdown()]).roleOf("ov_countdown")).not.toBe(
      "hero",
    );
    const rail = view.regions.find((r) => r.role === "rail");
    expect(rail?.widgets.map((w) => w.widget)).toEqual(["now_playing"]);
    // The hottest minute still takes the whole zone on Pulse.
    const hot = place("pulse", feed("called", 10), []);
    expect(hot.roleOf(hot.story)).toBe("full");
  });
  it("spotlights the evening's footage in the hero between sessions (q7)", () => {
    const url = "/api/tournament/footage/ft_1/file";
    const shot = { id: "ft_1", kind: "photo", url, muted: true, volume: 0, name: "Nova", tagged: [] }; // prettier-ignore
    const between: TourneyFeed = { ...feed("lobby", null), phase: null, footage_spotlight: shot };
    const { roleOf } = place("pulse", between, []);
    expect(roleOf("tournament:footage")).toBe("hero");
    expect(tourneyClaim(facts(between))?.content).toMatchObject({
      kind: "footage",
      footage: { kind: "photo", url, muted: true },
      heading: "Photo sent by Nova",
    });
    // Only the tournament's own files: another address is never drawn.
    const elsewhere = {
      ...between,
      footage_spotlight: { ...shot, url: "https://x.example/a.png" },
    };
    expect(tourneyClaim(facts(elsewhere))).toBeNull();
  });

  it("gives a crew spotlight the hero over the footage, even when the footage started later", () => {
    const url = "/api/tournament/footage/ft_1/file";
    const shot = { id: "ft_1", kind: "photo", url, muted: true, volume: 0, name: "Nova", tagged: [] }; // prettier-ignore
    const between: TourneyFeed = { ...feed("lobby", null), phase: null, footage_spotlight: shot };
    const spotlight = moment("ov_spotlight", {
      rank: 70,
      template: "standings",
      content: { title: "Standings" },
      starts_at: ago(600),
      regions: ["hero"],
    });
    // A finals rule at 65 too: the footage loses the tie whatever its start.
    const finals = moment("ov_finals", { rank: 65, starts_at: ago(600), regions: ["hero"] });
    for (const crew of [spotlight, finals]) {
      const { roleOf, shown } = place("pulse", between, [crew]);
      expect(roleOf(crew.id)).toBe("hero");
      expect(shown("tournament:footage")).toBe(false);
    }
  });
});
