/**
 * Every input a zone's build reads moves its version, now or at a rebuild it plans (#1154; the
 * recurring finding #1152 on state.ts): for each box type a zone can draw, one input changed at a
 * time, its data or a time the clock alone brings. An input only some box types read (their
 * sources are read only for a zone that draws them, README, Composed state) leaves every other
 * zone's version and rebuild time as they were (#1122's rule).
 */
import { readFileSync } from "node:fs";
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyFoodEvent } from "../src/compose/food.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { POOL_TYPES } from "../src/compose/pool.js";
import { checkinsMoved, keepPresence } from "../src/compose/stats.js";
import { keepVoice, playingMoved } from "../src/compose/bot-live.js";
import { SHOW_TYPES } from "../src/compose/show.js";
import type { ZoneComposed } from "../src/compose/state.js";
import { windowChangeAt } from "../src/compose/timeline.js";
import { ADMIN, CTX, HOST, MIN, NOW, iso, presence, setUp, tick, world } from "./coverage-world.js";
import type { World } from "./coverage-world.js";
import { DATABASE_URL, TENANTS, call, harness, pairDevice, png, upload } from "./helpers.js";
import type { Harness } from "./helpers.js";

/**
 * Each box type and the inputs it reads. A type with none draws only what the zone sets (`qr`'s
 * props) or has no source on main yet (`hot_game`, Moments' claim). Every type compose draws
 * must be listed (DRAWN): one added later fails the first test until it is.
 */
const TYPES: Record<string, readonly string[]> = {
  // The header's chips list the pizza orders too (#1088).
  clock: ["a chip falls due", "an order runs late"],
  logo: ["the theme's logo"],
  qr: [],
  embed: ["the theme's embeds"],
  ticker: ["the ticker's line"],
  agenda_now: ["now and next", "the line's hour moves"],
  agenda_timeline: ["the day's run of show", "the line's hour moves"],
  countdown: ["now and next"],
  next_chip: ["now and next"],
  venue_info: ["the venue's wifi"],
  food_status: ["a pizza order", "an order runs late"],
  playlist: ["a push"],
  photo: ["a photo"],
  photo_pop: ["a photo"],
  checkin_qr: ["the check-in code", "the code rotates"],
  stats: ["the presence count", "the check-in count"],
  activity_graph: ["the presence count"],
  today_numbers: ["the presence count", "a photo"],
  milestone: ["the presence count"],
  voice_rooms: ["the voice count"],
  now_playing: ["the players per game"],
  top_games: ["the game hours"],
  hot_game: [],
  // The bot's Finals read has no input in the coverage world yet: finals-view.test.ts and
  // finals-read.test.ts hold its state and its re-reads (#1730).
  finals: [],
  leaderboard: ["the tournament's leaderboard"],
  bracket: ["the tournament's bracket"],
  tournament_progress: ["the tournament's progress"],
  finalist_cards: ["the tournament's finalists"],
  player_spotlight: ["the tournament's spotlights"],
  stat_highlight: ["the tournament's stat_highlights"],
  rivalry: ["the tournament's rivalry"],
  climber: ["the tournament's climber"],
  session_recap: ["the tournament's recap"],
  best_moments: ["the tournament's best_moments"],
};

interface Input {
  /** `own`: read only for a zone that draws a type it feeds; `all`: read for every zone. */
  scope: "own" | "all";
  /** A clock input's instant: the zone must be rebuilt then. A data input changes now. */
  at?: (now: number) => number;
  apply: () => Promise<void> | void;
}

const TOURNEY_PARTS = ["leaderboard", "bracket", "progress", "finalists", "spotlights", "stat_highlights", "rivalry", "climber", "recap", "best_moments"] as const; // prettier-ignore

/**
 * The types compose draws: the cases of its view switch (widgets.ts, `fields`) and of the
 * tournament's (tourney.ts), and the evening's stories (show.ts), read from compose itself
 * (#1159): a type added there and nowhere else, Studio's lists included, has no entry until given
 * one. The pool's types and the built-ins' widgets join them (#1166): a type with no view case,
 * `hot_game` (a Moments claim), is still drawn and so still needs its entry.
 */
const DRAWN = [
  ...new Set([
    ...["widgets.ts", "tourney.ts"].flatMap((file) =>
      [
        ...readFileSync(new URL(`../src/compose/${file}`, import.meta.url), "utf8").matchAll(
          /^\s*case "([a-z_]+)":/gm,
        ),
      ].map((m) => m[1] as string),
    ),
    ...SHOW_TYPES,
    ...POOL_TYPES,
    ...BUILT_IN_LAYOUTS.flatMap((l) => l.regions.flatMap((r) => r.widgets.map((w) => w.widget))),
  ]),
];

describe("the box types compose draws", () => {
  it("are all read from its view switch, and each has an entry", () => {
    // The switch moving or changing shape must fail here, not leave the list short.
    expect(DRAWN).toEqual(
      expect.arrayContaining(["clock", "embed", "bracket", "rivalry", "hot_game"]),
    );
    expect(
      DRAWN.filter((t) => !(t in TYPES)),
      "box types with no entry",
    ).toEqual([]);
  });
});

describe.skipIf(!DATABASE_URL)("a zone's version follows every input its boxes read", () => {
  let h: Harness;
  let w: World;
  let compose: (type: string) => Promise<ZoneComposed>;
  const types = Object.keys(TYPES);
  const feeds = (input: string) => types.filter((t) => TYPES[t]?.includes(input));

  beforeAll(async () => {
    TENANTS[HOST] = CTX;
    h = await harness();
    await call(h, "GET", "/api/screen/zones", ADMIN);
    // The tick plays a push only for a zone with a screen.
    const { id } = await pairDevice(h);
    const placed = await call(h, "PUT", `/api/screen/devices/${id}/assignment`, { ...ADMIN, body: { zone_key: "main" } }); // prettier-ignore
    expect(placed.statusCode).toBe(200);
    w = world();
    ({ compose } = await setUp(h, w));
    // The data inputs change off the half second the clock inputs fall on, so a pushed image's
    // frames end at their own times.
    h.clock.now += 7_777;
  });
  afterAll(async () => {
    await h.close();
  });

  const all = async (): Promise<Map<string, ZoneComposed>> => {
    const out = new Map<string, ZoneComposed>();
    for (const t of types) out.set(t, await compose(t));
    return out;
  };

  const INPUTS: Record<string, Input> = {
    "the theme's logo": { scope: "all", apply: () => void (w.theme = { ...w.theme, logo_url: "/theming/a/logo-2.svg" }) }, // prettier-ignore
    "the theme's embeds": { scope: "all", apply: () => void (w.theme = { ...w.theme, embeds: [{ name: "demo", frame_url: "https://embed.example/other" }] }) }, // prettier-ignore
    "the ticker's line": {
      scope: "all",
      apply: async () => {
        const res = await call(h, "PUT", "/api/screen/ticker", { ...ADMIN, body: { text: "Crew line", until: null } }); // prettier-ignore
        expect(res.statusCode).toBe(200);
      },
    },
    "now and next": { scope: "all", apply: () => void (w.agenda = { current: [], next: w.agenda.next.map((i) => ({ ...i, title: "Demo Final", starts_at: iso(NOW + 95 * MIN) })) }) }, // prettier-ignore
    "the day's run of show": { scope: "all", apply: () => void (w.agendaDay = w.agendaDay.map((i) => (i.id === "cup" ? { ...i, title: "Demo Final" } : i))) }, // prettier-ignore
    "the venue's wifi": { scope: "all", apply: () => void (w.venue = { ...w.venue, wifi: [{ ssid: "demo-wifi-2", password: null, note: null, visibility: "public" }] }) }, // prettier-ignore
    "a pizza order": {
      scope: "all",
      apply: async () => {
        const order = { id: "o8", seq: 8, state: "open", pizzeria: { name: "Demo Pizzeria" }, closes_at: iso(h.clock.now + 90 * MIN), revision: 1 }; // prettier-ignore
        const event = { id: "e8", type: "pizza.order.opened", version: 1, time: iso(h.clock.now), source: "pizza", tenant: "alpha", data: { order } }; // prettier-ignore
        await withTenant("alpha", () => applyFoodEvent(h.db, event));
      },
    },
    "a push": {
      scope: "own",
      apply: async () => {
        const asset = await upload(h, "/api/screen/assets", await png(7), "slide.png", ADMIN);
        expect(asset.statusCode).toBe(201);
        const body = { zones: ["main"], asset_id: asset.json<{ id: string }>().id, until: iso(h.clock.now + 60 * MIN) }; // prettier-ignore
        expect((await call(h, "POST", "/api/screen/push", { ...ADMIN, body })).statusCode).toBe(
          201,
        );
        await tick(h);
      },
    },
    "a photo": {
      scope: "own",
      apply: async () => {
        const fields = { posted_at: iso(h.clock.now), caption: "Party" };
        const res = await upload(h, "/api/screen/photos", await png(8), "party.png", { ...ADMIN, fields }); // prettier-ignore
        expect(res.statusCode).toBe(201);
      },
    },
    "the check-in code": { scope: "own", apply: () => void (w.checkin = { ...w.checkin, code: "zzzzzzzzzzzzzzzzzzzzzz", url: "/notify/check-in?c=z" }) }, // prettier-ignore
    "the presence count": { scope: "own", apply: () => keepPresence(h.kv, "alpha", presence(h.clock.now, 120)) }, // prettier-ignore
    "the check-in count": {
      scope: "own",
      apply: async () => {
        w.checkins = 30;
        await checkinsMoved(h.kv, "alpha");
      },
    },
    "the voice count": { scope: "own", apply: () => keepVoice(h.kv, "alpha", { at: h.clock.now, interval_seconds: 60, rooms: [{ channel_id: "c_1", name: "Lobby", member_count: 9 }] }) }, // prettier-ignore
    "the players per game": {
      scope: "own",
      apply: async () => {
        w.playing = { ...w.playing, games: [{ game_id: "g_1", name: "Demo Game", player_count: 11 }] }; // prettier-ignore
        await playingMoved(h.kv, "alpha");
      },
    },
    // The bot's hours are read again a minute on: the zone plans that rebuild.
    "the game hours": { scope: "own", apply: () => void (w.gameHours = { ...w.gameHours, games: [{ game_id: "g_2", name: "Other Game", player_hours: 90, previous_rank: null }] }) }, // prettier-ignore
    ...Object.fromEntries(
      TOURNEY_PARTS.map((part) => [
        `the tournament's ${part}`,
        { scope: "all", apply: () => void (w.tourney = { ...w.tourney, [part]: { changed: part } }) } satisfies Input, // prettier-ignore
      ]),
    ),
    "a chip falls due": { scope: "own", at: () => NOW + 15 * MIN, apply: () => undefined },
    "the code rotates": {
      scope: "own",
      at: () => NOW + 25 * MIN,
      apply: () => void (w.checkin = { ...w.checkin, code: "yyyyyyyyyyyyyyyyyyyyyy", url: "/notify/check-in?c=y", rotates_at: iso(NOW + 50 * MIN), valid_until: iso(NOW + 51 * MIN) }), // prettier-ignore
    },
    "an order runs late": { scope: "own", at: () => NOW + 40 * MIN, apply: () => undefined },
    // The hour after next: NOW is the real time (a photo's arrival is the database's), and the
    // next hour can be the one after the latest presence count, when Today in numbers' hours
    // turn too (#1142), so a run started a quarter past the hour failed (#1184).
    "the line's hour moves": { scope: "own", at: (now) => windowChangeAt(windowChangeAt(now, "UTC"), "UTC"), apply: () => undefined }, // prettier-ignore
  };

  it("defines an input for every name a box type gives, and none no type reads", () => {
    const named = new Set(Object.values(TYPES).flat());
    expect(
      [...named].filter((n) => !(n in INPUTS)),
      "inputs never defined",
    ).toEqual([]);
    expect(
      Object.keys(INPUTS).filter((n) => !named.has(n)),
      "inputs no type reads",
    ).toEqual([]);
  });

  /** Composes a zone at each rebuild it plans, up to five minutes on, until its version moves. */
  async function movesBy(type: string, was: string, first: ZoneComposed): Promise<boolean> {
    let next = first.nextChangeAt;
    const horizon = h.clock.now + 5 * MIN;
    while (next !== null && next <= horizon) {
      h.clock.now = next;
      const now = await compose(type);
      if (now.fingerprint !== was) return true;
      next = now.nextChangeAt;
    }
    return false;
  }

  const dataInputs = Object.keys(INPUTS).filter((n) => INPUTS[n]?.at === undefined);
  // The game hours last: their rebuild a minute on moves the clock.
  dataInputs.sort((a, b) => Number(a === "the game hours") - Number(b === "the game hours"));

  it.each(dataInputs)("data: %s", async (name) => {
    const input = INPUTS[name] as Input;
    const before = await all();
    await input.apply();
    const after = await all();
    const fed = feeds(name);
    for (const type of types) {
      const was = before.get(type) as ZoneComposed;
      const now = after.get(type) as ZoneComposed;
      if (!fed.includes(type)) {
        if (input.scope === "all") continue;
        expect(now.fingerprint, `${type}'s version moved for ${name}`).toBe(was.fingerprint);
        expect(now.nextChangeAt, `${type}'s rebuild moved for ${name}`).toBe(was.nextChangeAt);
      }
    }
    for (const type of fed) {
      const was = before.get(type) as ZoneComposed;
      const now = after.get(type) as ZoneComposed;
      if (now.fingerprint !== was.fingerprint) continue;
      expect(await movesBy(type, was.fingerprint, now), `${type} never shows ${name}`).toBe(true);
    }
  });

  const clockInputs = Object.keys(INPUTS).filter((n) => INPUTS[n]?.at !== undefined);

  it.each(clockInputs)("clock: %s", async (name) => {
    const input = INPUTS[name] as Input;
    const at = (input.at as (now: number) => number)(h.clock.now);
    expect(at, `${name} comes after the steps before it`).toBeGreaterThan(h.clock.now);
    h.clock.now = at - 1;
    const before = await all();
    const fed = feeds(name);
    for (const type of types) {
      const next = (before.get(type) as ZoneComposed).nextChangeAt;
      if (fed.includes(type)) expect(next, `${type} is not rebuilt when ${name}`).toBe(at);
      else expect(next, `${type} is rebuilt when ${name}, which it never draws`).not.toBe(at);
    }
    h.clock.now = at;
    await input.apply();
    for (const type of fed) {
      const now = await compose(type);
      expect(now.fingerprint, `${type}'s version stays when ${name}`).not.toBe(
        (before.get(type) as ZoneComposed).fingerprint,
      );
    }
  });
});
