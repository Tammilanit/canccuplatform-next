/**
 * The `hot_game` view-model from the games module's surges on now (contracts/screen.md, Widgets;
 * #1265, frames r6-01 and r6-02): one hot game, the newest surge's; its art from the art order,
 * the players with the rise, the bars of the last 30 minutes, the "Follow it" QR to the game's
 * hub page and the hold from the event's setting.
 */
import { describe, expect, it } from "vitest";
import { barsOf, hotGameFields, playingWithGames } from "../src/compose/hot-game.js";
import { qrImage, viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { guestClaim, guestView } from "../src/compose/now-view.js";
import { overrideOf } from "../src/compose/claims.js";
import type { Claim } from "../src/compose/claims.js";
import { hotClaim } from "../src/compose/zone-claims.js";
import type { GameRead, LiveSurge } from "../src/compose/hot-game.js";

const MIN = 60_000;
const LAST = Date.parse("2026-12-11T20:41:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const game = (id: string, art: GameRead["art"] = { icon: null, cover: null }): GameRead => ({
  id,
  name: id === "g_1" ? "Starfall Rally" : "Demo Quest",
  status: "active",
  cover_url: art.cover?.url ?? null,
  art,
});
const COVER = { url: "/api/games/art/c1.webp", width: 2560, height: 827 };
const ICON = { url: "/api/games/art/i1.webp", width: 128, height: 128 };

/** The frame's surge: 3-minute steps 2,3,3,2,3,3,4,6,8,9 over 30 minutes, since 22:31. */
const SPARK = [2, 3, 3, 2, 3, 3, 4, 6, 8, 9];
const minutes = SPARK.flatMap((p, i) =>
  [2, 1, 0].map((back) => ({ at: iso(LAST - ((9 - i) * 3 + back) * MIN), players: p })),
);
const surge = (over: Partial<LiveSurge> = {}): LiveSurge => ({
  game: game("g_1", { icon: ICON, cover: COVER }),
  started_at: iso(LAST - 10 * MIN),
  players: 9,
  from: { players: 3, at: iso(LAST - 10 * MIN) },
  minutes,
  ...over,
});
const opts = {
  origin: "https://demo.example",
  holdMs: 90_000,
  time: (s: string) => s.slice(11, 16),
  qr: qrImage,
  nowMs: LAST,
};

describe("the hot game's view-model", () => {
  it("draws the newest surge's game with its art, rise, bars, follow QR and hold", () => {
    const v = hotGameFields([surge(), surge({ game: game("g_2"), started_at: iso(LAST - 20 * MIN) })], opts); // prettier-ignore
    expect(v?.game).toEqual({
      id: "g_1",
      name: "Starfall Rally",
      cover_url: COVER.url,
      cover_width: 2560,
      icon_url: ICON.url,
      icon_width: 128,
    });
    expect(v?.players).toBe(9);
    expect(v?.since).toBe(iso(LAST - 10 * MIN));
    expect(v?.rise).toEqual({ from: 3, by: 6, at: iso(LAST - 10 * MIN), at_text: "20:31" });
    expect(v?.hold_until).toBe(iso(LAST - 10 * MIN + 90_000));
    const follow = v?.follow as { url: string; label: string; image_url: string };
    expect(follow.url).toBe("https://demo.example/games/g_1");
    expect(follow.label).toBe("Follow it");
    expect(follow.image_url).toMatch(/^data:image\/svg\+xml;base64,/);
    expect((v?.bars as unknown[]).length).toBe(10);
    // Ten minutes in, past the 90 s hold: no bar left to drain.
    expect(v?.drain).toBeNull();
    const early = hotGameFields([surge()], { ...opts, nowMs: LAST - 10 * MIN + 30_000 });
    expect(early?.drain).toEqual({ at: iso(LAST - 10 * MIN + 90_000), end: iso(LAST - 10 * MIN + 180_000), stage: "hold" }); // prettier-ignore
  });

  it("answers null with no surge on", () => {
    expect(hotGameFields([], opts)).toBeNull();
  });

  it("leaves out art the game has not got, and a rise that is no rise", () => {
    const v = hotGameFields([surge({ game: game("g_1"), from: { players: 9, at: iso(LAST) } })], opts); // prettier-ignore
    expect(v?.game).toEqual({ id: "g_1", name: "Starfall Rally", cover_url: null });
    expect(v?.rise).toEqual({ from: 9, at: iso(LAST), at_text: "20:41" });
    expect(hotGameFields([surge({ from: null })], opts)?.rise).toBeNull();
  });

  it("bins the last 30 minutes into ten 3-minute bars, warm since the surge", () => {
    const bars = barsOf(minutes, LAST - 10 * MIN);
    expect(bars.map((b) => b.players)).toEqual(SPARK);
    expect(bars.map((b) => b.hot)).toEqual([...Array<boolean>(7).fill(false), true, true, true]);
    // Each bar's height out of 10 against the highest, never 0 for a counted player.
    expect(bars.map((b) => b.level)).toEqual([2, 3, 3, 2, 3, 3, 4, 7, 9, 10]);
  });

  it("draws bars with no minutes as empty, and a minute without players as 0", () => {
    expect(barsOf([], LAST).every((b) => b.players === 0 && b.level === 0)).toBe(true);
    const one = barsOf([{ at: iso(LAST), players: 1 }], LAST);
    expect(one.at(-1)).toEqual({ players: 1, level: 10, hot: true });
  });
});

describe("Playing now with the catalogue's art", () => {
  const view = {
    available: true,
    games: [
      { game_id: "g_1", name: "Starfall Rally", players: 9 },
      { game_id: "g_2", name: "Demo Quest", players: 5 },
      { game_id: "g_3", name: "Demo Tool", players: 2 },
      { game_id: null, application_id: "42", name: "Detected", players: 1 },
    ],
  };
  const games = new Map<string, GameRead>([
    ["g_1", game("g_1", { icon: ICON, cover: COVER })],
    ["g_2", game("g_2", { icon: ICON, cover: null })],
    ["g_3", { ...game("g_3"), status: "hidden" }],
  ]);

  it("gives each game its large picture with its width, marks the hot one with its rise, drops ignored ones", () => {
    const out = playingWithGames(view, games, surge());
    expect(out?.games).toEqual([
      { game_id: "g_1", name: "Starfall Rally", players: 9, cover_url: COVER.url, cover_width: 2560, hot: true, rise_by: 6 }, // prettier-ignore
      { game_id: "g_2", name: "Demo Quest", players: 5 },
      { game_id: null, application_id: "42", name: "Detected", players: 1 },
    ]);
  });

  it("is empty once only ignored games are left", () => {
    const only = { available: true, games: [{ game_id: "g_3", name: "Demo Tool", players: 2 }] };
    expect(playingWithGames(only, games, undefined)).toBeNull();
  });

  it("marks the hot row without a rise where the surge has no count before it or none above it", () => {
    for (const s of [
      surge({ from: null }),
      surge({ from: { players: 9, at: iso(LAST - 10 * MIN) } }),
    ]) {
      const hot = (playingWithGames(view, games, s)?.games as Record<string, unknown>[])[0];
      expect(hot).toMatchObject({ game_id: "g_1", hot: true });
      expect(hot).not.toHaveProperty("rise_by");
    }
  });
});

// The frames' avatars with names (r6-01): the hot game's players as its Playing now row names
// them, by default (#1494), and never for a guest of the hub (contracts/screen.md, Names on a
// screen; One source, two surfaces).
describe("the hot game's names", () => {
  const playing = {
    available: true,
    games: [
      { game_id: "g_2", name: "Demo Quest", players: 5, names: ["Demo Bea"] },
      { game_id: "g_1", name: "Starfall Rally", players: 9, names: ["Demo Ada", "Demo Cy"] },
    ],
  };
  const facts = (p: Record<string, unknown> | null) =>
    ({ now: new Date(LAST), timeZone: "UTC", origin: "https://demo.example", surges: [surge()], playing: p }) as unknown as ZoneFacts; // prettier-ignore

  it("takes its Playing now row's names by default (#1494), none without the row's", () => {
    expect(viewOf("hot_game", {}, facts(playing)).names).toEqual(["Demo Ada", "Demo Cy"]);
    expect(viewOf("hot_game", {}, facts(null))).not.toHaveProperty("names");
  });

  // Playing now's row is kept up to 15 minutes while presence is late (#1514): old names.
  it("names nobody while the bot's presence counts are late or gone", () => {
    for (const state of ["late", "gone"] as const) {
      const late = { ...facts(playing), botLate: { presence: { as_of: LAST - 3 * MIN, state } } };
      const view = viewOf("hot_game", {}, late as ZoneFacts);
      expect(view.players).toBe(9);
      expect(view).not.toHaveProperty("names");
    }
    const voice = { ...facts(playing), botLate: { voice: { as_of: LAST - 3 * MIN, state: "late" } } }; // prettier-ignore
    expect(viewOf("hot_game", {}, voice as unknown as ZoneFacts).names).toEqual(["Demo Ada", "Demo Cy"]); // prettier-ignore
  });

  it("goes to a signed-in member only in the hub's view", () => {
    const w = { widget: "hot_game", view: viewOf("hot_game", {}, facts(playing)) };
    expect(guestView(w).view.names).toBeUndefined();
    expect(guestView(w).view.players).toBe(9);
  });

  it("leaves Playing now's names out of a guest's view, game by game (#1494)", () => {
    const w = { widget: "now_playing", view: viewOf("now_playing", {}, facts(playing)) };
    expect(JSON.stringify(w.view)).toContain("Demo Ada");
    const guest = guestView(w).view as unknown as { games: Record<string, unknown>[] };
    expect(guest.games.map((g) => g.players)).toEqual([5, 9]);
    expect(JSON.stringify(guest)).not.toMatch(/Demo (Ada|Bea|Cy)/);
  });

  // Moments' hot game takes Screen's fields, names too (zone-claims.ts, hotClaim): the hub's
  // regions carry the claim, so a guest's answer drops them there as from the widget.
  it("leaves the names out of a guest's claims, their steps and their aside", () => {
    const o = overrideOf({
      id: "hot:g_1",
      kind: "block",
      zones: [],
      rank: 50,
      source: { module: "moments", event_id: null, ref: "g_1" },
      template: "hot_game",
      content: { game: { id: "g_1", name: "Starfall Rally", cover_url: null }, players: 7 },
      regions: ["hero"],
      starts_at: iso(LAST - 10 * MIN),
      ends_at: null,
    });
    if (o === null) throw new Error("fixture does not parse");
    const { content } = hotClaim(o, facts(playing));
    const claim: Claim = { override_id: o.id, hidden: false, role: "full", rank: 50, template: "hot_game", content, steps: null, sound: null, on_end: "next", starts_at: o.starts_at, ends_at: null, expires_at: null }; // prettier-ignore
    expect(claim.content.names).toEqual(["Demo Ada", "Demo Cy"]);
    const steps = [
      { template: "now_playing", content: viewOf("now_playing", {}, facts(playing)), duration_ms: 8000 }, // prettier-ignore
      { template: "hot_game", content: claim.content, duration_ms: 8000 },
    ];
    const aside = { widget: "now_playing", view: viewOf("now_playing", {}, facts(playing)) };
    const full = { ...claim, steps, aside };
    expect(JSON.stringify(full)).toMatch(/Demo Bea/);
    const guest = guestClaim(full);
    expect(JSON.stringify(guest)).not.toMatch(/Demo (Ada|Bea|Cy)/);
    expect(guest.content.players).toBe(9);
    expect(guest.steps?.map((s) => s.template)).toEqual(["now_playing", "hot_game"]);
    expect(guest.aside?.widget).toBe("now_playing");
  });
});
