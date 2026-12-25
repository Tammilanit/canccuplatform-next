/** Surges from the bot's minute counts, their events and the 24-hour preview (contracts/games.md). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { handlePlatformEvent } from "../src/consumer.js";
import {
  DATABASE_URL,
  PAINTER,
  PILOTS,
  RACING,
  TRUNCATE,
  freshDatabase,
  scalar,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

const MIN = 60_000;
const racing = (players: number) => ({ application_id: "100000000000000001", name: "Racing League", players }); // prettier-ignore
const pilots = (players: number) => ({ application_id: null, name: "SpacePilots", players });
const painter = (players: number) => ({ application_id: "100000000000000006", name: "Pixel Painter", players }); // prettier-ignore

describe.skipIf(!DATABASE_URL)("surges", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    await w.refresh();
  });

  /** One minute's counts, then the clock moves on a minute. */
  const minute = async (...activities: Parameters<World["counted"]>[1]) => {
    await w.counted("demo", activities);
    w.now = new Date(w.now.getTime() + MIN);
  };
  const surges = (tenant = "demo"): Event[] =>
    w.events(tenant).filter((e) => e.type.startsWith("games.surge."));

  it("starts when a game reaches the threshold and rose by two within 10 minutes", async () => {
    await minute(racing(1));
    await minute(racing(3));
    expect(surges()).toEqual([]);
    await minute(racing(4));
    const [started] = surges();
    expect(started?.type).toBe("games.surge.started");
    expect(started?.data).toEqual({
      game: { id: RACING, name: "Racing League", cover_url: null },
      players: 4,
      threshold: 4,
    });
  });

  it("ends after two counted minutes below the threshold, and only then", async () => {
    await minute(racing(1));
    await minute(racing(6));
    await minute(racing(2));
    await minute(racing(5));
    await minute(racing(3));
    expect(surges().map((e) => e.type)).toEqual(["games.surge.started"]);
    await minute();
    const ended = surges()[1];
    expect(ended?.type).toBe("games.surge.ended");
    expect(ended?.data).toEqual({ game: { id: RACING, name: "Racing League" }, players: 0 });
  });

  it("adds an activity's players to its game whether it matched by id or by name", async () => {
    await minute(pilots(1));
    await minute(pilots(2), { application_id: "100000000000000002", name: "Space Pilots", players: 2 }); // prettier-ignore
    expect(surges().map((e) => (e.data.game as { id: string }).id)).toEqual([PILOTS]);
    expect(surges()[0]?.data.players).toBe(4);
  });

  it("never surges an ignored game", async () => {
    expect((await w.call("crew", "PUT", `/api/games/catalogue/${PAINTER}/ignored`)).statusCode).toBe(200); // prettier-ignore
    await minute(painter(1));
    await minute(painter(9));
    expect(surges()).toEqual([]);
  });

  it("does not surge a game just un-ignored: its first counted minute is no rise", async () => {
    const path = `/api/games/catalogue/${PAINTER}/ignored`;
    expect((await w.call("crew", "PUT", path)).statusCode).toBe(200);
    await minute(painter(9));
    expect((await w.call("crew", "DELETE", path)).statusCode).toBe(200);
    await minute(painter(9));
    expect(surges()).toEqual([]);
  });

  it("does not surge a game un-ignored while people play it on the minutes after (#1590)", async () => {
    const path = `/api/games/catalogue/${PAINTER}/ignored`;
    expect((await w.call("crew", "PUT", path)).statusCode).toBe(200);
    await minute(painter(9), racing(1));
    await minute(painter(9), racing(1));
    expect((await w.call("crew", "DELETE", path)).statusCode).toBe(200);
    // The minutes it was ignored count no 0 for it: 9 all along is no rise.
    for (let i = 0; i < 4; i += 1) await minute(painter(9), racing(1));
    expect(surges()).toEqual([]);
    // A real rise after the un-ignore still counts.
    await minute(painter(12), racing(1));
    expect(surges().map((e) => [e.type, e.data.players])).toEqual([["games.surge.started", 12]]);
  });

  it("does not surge a game un-ignored when the next minute still misses it (#1590)", async () => {
    const path = `/api/games/catalogue/${PAINTER}/ignored`;
    expect((await w.call("crew", "PUT", path)).statusCode).toBe(200);
    await minute(painter(9), racing(1));
    expect((await w.call("crew", "DELETE", path)).statusCode).toBe(200);
    // The bot's copy of the entries is up to 30 s old: its next minute leaves the game out.
    await minute(racing(1));
    for (let i = 0; i < 3; i += 1) await minute(painter(9), racing(1));
    expect(surges()).toEqual([]);
  });

  it("never surges an activity that is not on the list", async () => {
    await minute({ application_id: null, name: "Not A Listed Game", players: 1 });
    await minute({ application_id: null, name: "Not A Listed Game", players: 9 });
    expect(surges()).toEqual([]);
  });

  it("follows the event's settings: surges off, the threshold and surge_rise off", async () => {
    w.rule.set("demo", { on: false, threshold: 4, rise: 2, cooldownMinutes: 15 });
    await minute(racing(1));
    await minute(racing(8));
    expect(surges()).toEqual([]);
    w.rule.set("demo", { on: true, threshold: 6, rise: 0, cooldownMinutes: 15 });
    await minute(pilots(5));
    expect(surges()).toEqual([]);
    await minute(pilots(6));
    expect(surges().map((e) => e.data.threshold)).toEqual([6]);
  });

  it("keeps the minute but starts nothing while admin's settings cannot be read", async () => {
    w.rule.set("demo", null);
    await minute(racing(1));
    await minute(racing(6));
    expect(surges()).toEqual([]);
    w.rule.delete("demo");
    await minute(racing(6));
    // The kept minutes are the rise's ground: 1 two minutes back.
    expect(surges().map((e) => e.type)).toEqual(["games.surge.started"]);
  });

  it("counts a minute once, also when it comes twice or to two containers", async () => {
    await minute(racing(1));
    await w.counted("demo", [racing(6)]);
    await w.counted("demo", [racing(6)]);
    expect(surges()).toHaveLength(1);
    expect(await scalar(pool, "SELECT count(*)::int FROM games_minutes")).toBe(2);
  });

  it("keeps 48 hours of minutes and drops older ones", async () => {
    await minute(racing(1));
    w.now = new Date(w.now.getTime() + 48 * 60 * MIN);
    await minute(racing(1));
    expect(await scalar(pool, "SELECT count(*)::int FROM games_minutes")).toBe(1);
  });

  it("drops the event's minutes and surges when the event is deleted", async () => {
    await minute(racing(1));
    await minute(racing(6));
    const e = { type: "tenants.tenant.deleted", source: "tenants", data: { tenant_id: "demo" } };
    await withTenant("demo", () => handlePlatformEvent(w.deps, e as unknown as Event));
    expect(await scalar(pool, "SELECT count(*)::int FROM games_minutes")).toBe(0);
    expect(await scalar(pool, "SELECT count(*)::int FROM games_surges")).toBe(0);
  });

  describe("the 24-hour preview", () => {
    const preview = (who: string | null, q = "") =>
      w.call(who, "GET", `/api/games/surges/preview${q}`);

    beforeEach(async () => {
      // A level game (Space Pilots at 5 all along) and one that rises (Racing League 1 → 5).
      for (let i = 0; i < 12; i += 1) await minute(pilots(5), racing(i < 11 ? 1 : 5));
    });

    it("answers which games would have surged under the event's settings", async () => {
      const r = await preview("admin");
      expect(r.statusCode).toBe(200);
      const body = r.json<{
        threshold: number;
        rise: string;
        cooldown_minutes: number;
        from: string;
        to: string;
        games: { game: { id: string; name: string }; surges: number }[];
        surges: { game: { id: string }; started_at: string; ended_at: string | null }[];
      }>();
      expect(body).toMatchObject({ threshold: 4, rise: "2", cooldown_minutes: 15 });
      expect(Date.parse(body.to) - Date.parse(body.from)).toBe(24 * 60 * MIN);
      expect(body.games).toEqual([{ game: { id: RACING, name: "Racing League" }, surges: 1 }]);
      expect(body.surges.map((s) => [s.game.id, s.ended_at])).toEqual([[RACING, null]]);
    });

    it("replays the minutes under the settings it is given", async () => {
      const off = (await preview("admin", "?rise=off")).json<{ games: { game: { id: string } }[] }>(); // prettier-ignore
      expect(off.games.map((g) => g.game.id).sort()).toEqual([RACING, PILOTS].sort());
      const high = (await preview("admin", "?threshold=6&rise=off&cooldown_minutes=30")).json<{ games: unknown[] }>(); // prettier-ignore
      expect(high.games).toEqual([]);
    });

    it("leaves a game's minutes before its un-ignore out of its rise (#1590)", async () => {
      const path = `/api/games/catalogue/${PAINTER}/ignored`;
      expect((await w.call("crew", "PUT", path)).statusCode).toBe(200);
      await minute(painter(9), racing(1));
      expect((await w.call("crew", "DELETE", path)).statusCode).toBe(200);
      for (let i = 0; i < 3; i += 1) await minute(painter(9), racing(1));
      const r = (await preview("admin")).json<{ games: { game: { id: string } }[] }>();
      expect(r.games.map((g) => g.game.id)).toEqual([RACING]);
    });

    it("needs games.catalogue.moderate, and takes only the settings' values", async () => {
      expect((await preview(null)).statusCode).toBe(401);
      expect((await preview("member")).statusCode).toBe(403);
      const bad = ["?threshold=1", "?rise=3", "?cooldown_minutes=0", "?threshold=x"];
      // Names every object has are no value either.
      bad.push("?rise=constructor", "?rise=toString", "?rise=__proto__");
      for (const q of bad) {
        const r = await preview("admin", q);
        expect(r.statusCode, q).toBe(400);
        expect(r.json<{ error: { code: string } }>().error.code).toBe("invalid_request");
      }
    });

    it("answers 503 when the event's own settings cannot be read", async () => {
      w.rule.set("demo", null);
      const r = await preview("admin", "?threshold=4");
      expect(r.statusCode).toBe(503);
      expect(r.json<{ error: { code: string } }>().error.code).toBe("admin_unavailable");
      // With every setting given, the event's own are not needed.
      const all = await preview("admin", "?threshold=4&rise=2&cooldown_minutes=15");
      expect(all.statusCode).toBe(200);
    });
  });
});
