/**
 * The Dashboard's voice rooms and now playing boxes, composed from the bot's module reads
 * (contracts/screen.md, Widgets: `voice_rooms`, `now_playing`; Boxes waiting for their source).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATABASE_URL, call, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

interface Region {
  id: string;
  widgets: { widget: string; view: Record<string, unknown> }[];
  order: number[];
}

describe.skipIf(!DATABASE_URL)("the Dashboard fed by the bot", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await call(h, "POST", "/api/screen/zones", {
      session: "admin",
      body: { key: "hall", name: "Hall", layout_id: "dashboard" },
    });
  });
  afterAll(async () => {
    await h.close();
  });

  const regions = async () =>
    (await call(h, "GET", "/api/screen/zones/hall/state", { session: "admin" })).json<{
      regions: Region[];
    }>().regions;
  const box = async (id: string) => (await regions()).find((r) => r.id === id);
  // A pool box lists the whole fitting pool (#923); what it plays is its `order`, from which an
  // empty widget is left out, so a box with the bot's counts never shows an empty countdown.
  const played = async (id: string) => {
    const r = await box(id);
    return (r?.order ?? []).map((i) => r?.widgets[i]);
  };

  it("gives the voice and games boxes away while the bot has nothing to show", async () => {
    h.sources.voice = { available: false, as_of: null, channels: [] };
    h.sources.playing = { available: false, as_of: null, games: [] };
    h.sources.gameHours = { since: null, window_hours: 96, games: [], others_hours: 0 };
    const ids = (await regions()).map((r) => r.id);
    expect(ids).not.toContain("voice");
    expect(ids).not.toContain("top_games");
  });

  it("draws the busy public rooms and the players per game once the bot counts them", async () => {
    // Past the 2 minutes a kept answer holds without a count from the bot.
    h.clock.now += 121_000;
    h.sources.voice = {
      available: true,
      as_of: new Date(h.clock.now).toISOString(),
      channels: [
        { channel_id: "300000000000000011", name: "Match 3 · Team A", member_count: 5 },
        { channel_id: "300000000000000010", name: "Lobby", member_count: 14 },
      ],
    };
    h.sources.playing = {
      available: true,
      as_of: new Date(h.clock.now).toISOString(),
      games: [{ game_id: null, name: null, player_count: 11 }],
    };
    const voice = await played("voice");
    expect(voice.map((w) => w?.widget)).not.toContain("countdown");
    // The box's own pick (#923 D7, Q5): it comes at least as often as anything else there.
    const turns = (type: string) => voice.filter((w) => w?.widget === type).length;
    expect(turns("voice_rooms")).toBeGreaterThanOrEqual(
      Math.max(...voice.map((w) => turns(w?.widget ?? ""))),
    );
    expect(voice.find((w) => w?.widget === "voice_rooms")).toMatchObject({
      widget: "voice_rooms",
      view: {
        empty: false,
        rooms: [
          { name: "Lobby", member_count: 14 },
          { name: "Match 3 · Team A", member_count: 5 },
        ],
      },
    });
    // Counts only: no Discord id or channel reaches a screen.
    expect(JSON.stringify(await regions())).not.toContain("30000000000000001");
  });

  it("ranks the top games by player-hours over the event's window", async () => {
    h.clock.now += 61_000;
    h.sources.gameHours = {
      since: null,
      window_hours: 96,
      games: [{ game_id: null, application_id: "900", name: "Rocket Game", player_hours: 12.5, previous_rank: null }], // prettier-ignore
      others_hours: 1,
    };
    const games = await played("top_games");
    expect(games.map((w) => w?.widget)).not.toContain("countdown");
    const turns = (type: string) => games.filter((w) => w?.widget === type).length;
    expect(turns("top_games")).toBeGreaterThanOrEqual(
      Math.max(...games.map((w) => turns(w?.widget ?? ""))),
    );
    expect(games.find((w) => w?.widget === "top_games")).toMatchObject({
      widget: "top_games",
      view: {
        empty: false,
        window_hours: 96,
        games: [{ game_id: null, name: "Rocket Game", rank: 1, hours: 13, level: 10, tag: "new" }],
        others: { hours: 1 },
      },
    });
  });

  it("gives the hub's view of the zone the same players per game", async () => {
    const now = (await call(h, "GET", "/api/screen/now?zone=hall", { host: "alpha.test" })).json<{
      regions: Region[];
    }>();
    const playing = now.regions.flatMap((r) => r.widgets).find((w) => w.widget === "now_playing");
    expect(playing?.view).toMatchObject({ empty: false, others: { players: 11 } });
  });

  // #1494: the bot names everyone playing by their nick; every screen shows them unless its zone
  // switches them off, and the hub gives them to a signed-in member only.
  describe("names on Playing now", () => {
    const nowPlaying = async () =>
      (await regions()).flatMap((r) => r.widgets).find((w) => w.widget === "now_playing")?.view;
    const named = ["Ash", "Juno", "Pike", "Rax", "Vega", "Wren"];

    it("names each game's players by default, at most five", async () => {
      h.clock.now += 121_000;
      h.sources.playing = {
        available: true,
        as_of: new Date(h.clock.now).toISOString(),
        games: [
          { game_id: "g_quest", name: "Demo Quest", player_count: 7, names: named },
          { game_id: "g_kart", name: "Demo Kart", player_count: 2 },
        ],
      };
      const view = (await nowPlaying()) as { games: Record<string, unknown>[] } | undefined;
      expect(view?.games[0]).toMatchObject({ game_id: "g_quest", players: 7, names: named.slice(0, 5) }); // prettier-ignore
      expect(view?.games[1]).not.toHaveProperty("names");
    });

    it("gives the names to a signed-in member of the hub, never to a guest", async () => {
      const hub = async (session?: string) =>
        (await call(h, "GET", "/api/screen/now?zone=hall", { host: "alpha.test", ...(session === undefined ? {} : { session }) })).json<{ regions: Region[] }>() // prettier-ignore
          .regions.flatMap((r) => r.widgets).find((w) => w.widget === "now_playing")?.view as { games: Record<string, unknown>[] } | undefined; // prettier-ignore
      expect((await hub("admin"))?.games[0]?.names).toEqual(named.slice(0, 5));
      const guest = await hub();
      expect(guest?.games[0]).toMatchObject({ game_id: "g_quest", players: 7 });
      expect(JSON.stringify(guest)).not.toContain("Juno");
    });

    it("leaves them out on a zone that switches names off", async () => {
      const zone = (await call(h, "GET", "/api/screen/zones/hall", { session: "admin" })).json<Record<string, unknown>>(); // prettier-ignore
      expect(zone.show_names).toBe(true);
      const saved = await call(h, "PUT", "/api/screen/zones/hall", {
        session: "admin",
        body: { key: "hall", name: "Hall", layout_id: "dashboard", show_names: false, revision: zone.revision }, // prettier-ignore
      });
      expect(saved.statusCode).toBe(200);
      const view = await nowPlaying();
      expect(view).toMatchObject({ games: [{ game_id: "g_quest", players: 7 }, { game_id: "g_kart" }] }); // prettier-ignore
      expect(JSON.stringify(await regions())).not.toContain("Juno");
    });
  });
});
