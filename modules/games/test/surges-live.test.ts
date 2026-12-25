/**
 * The surges on now, for the screens' hot game (contracts/games.md, For the screens; #1265): each
 * game with its players now, the rise's ground and the last 30 counted minutes, and the event's
 * entries with their art for Screen, the bot's read of them.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, PAINTER, RACING, SERVICE_KEY, TRUNCATE, freshDatabase, world } from "./helpers.js"; // prettier-ignore
import type { World } from "./helpers.js";

const MIN = 60_000;
const racing = (players: number) => ({ application_id: "100000000000000001", name: "Racing League", players }); // prettier-ignore
const painter = (players: number) => ({ application_id: "100000000000000006", name: "Pixel Painter", players }); // prettier-ignore

interface Live {
  surges: {
    game: { id: string; name: string; status: string; art: unknown };
    started_at: string;
    players: number;
    from: { players: number; at: string } | null;
    minutes: { at: string; players: number }[];
  }[];
}

describe.skipIf(!DATABASE_URL)("the surges on now, for the screens", () => {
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

  const minute = async (...activities: Parameters<World["counted"]>[1]) => {
    await w.counted("demo", activities);
    w.now = new Date(w.now.getTime() + MIN);
  };
  const as = (module: string) => new ServiceIdentity({ module, key: SERVICE_KEY }).headers("games");
  const live = (module = "screen") =>
    w.app.inject({ url: "/internal/games/surges/live?tenant_id=demo", headers: as(module) });
  const at = (n: number) => new Date(w.now.getTime() - n * MIN).toISOString();

  it("answers each surge on with its players now, the rise's ground and its minutes", async () => {
    for (const n of [2, 3, 2, 3, 3]) await minute(racing(n));
    await minute(racing(5));
    await minute(racing(7), painter(1));
    const res = await live();
    expect(res.statusCode).toBe(200);
    const [hot, ...rest] = res.json<Live>().surges;
    expect(rest).toEqual([]);
    expect(hot?.game).toMatchObject({ id: RACING, name: "Racing League", status: "active" });
    expect(hot?.game.art).toEqual({ icon: null, cover: null });
    // It started at the sixth minute (5 players, up from 2); 7 play in the newest.
    expect(hot?.started_at).toBe(at(2));
    expect(hot?.players).toBe(7);
    // The rise's ground: the fewest players of the 10 minutes before the start, the latest such.
    expect(hot?.from).toEqual({ players: 2, at: at(5) });
    expect(hot?.minutes).toEqual([2, 3, 2, 3, 3, 5, 7].map((players, i) => ({ at: at(7 - i), players }))); // prettier-ignore
  });

  it("keeps the last 30 minutes, counting a minute without the game as 0", async () => {
    for (let i = 0; i < 35; i++) await minute(i === 20 ? painter(1) : racing(1));
    await minute(racing(4));
    const [hot] = (await live()).json<Live>().surges;
    expect(hot?.minutes).toHaveLength(30);
    expect(hot?.minutes.at(-1)).toEqual({ at: at(1), players: 4 });
    expect(hot?.minutes.find((m) => m.at === at(16))?.players).toBe(0);
  });

  it("leaves out an ended surge and an ignored game", async () => {
    await minute(racing(1), painter(1));
    await minute(racing(4), painter(4));
    expect((await live()).json<Live>().surges.map((s) => s.game.id).sort()).toEqual([RACING, PAINTER].sort()); // prettier-ignore
    expect((await w.call("crew", "PUT", `/api/games/catalogue/${PAINTER}/ignored`)).statusCode).toBe(200); // prettier-ignore
    expect((await live()).json<Live>().surges.map((s) => s.game.id)).toEqual([RACING]);
    await minute();
    await minute();
    expect((await live()).json<Live>().surges).toEqual([]);
  });

  it("is Screen's and Notify's (Now's hot game, #1557); the bot and Screen read the entries", async () => {
    expect((await live("bot")).statusCode).toBe(403);
    expect((await live("notify")).statusCode).toBe(200);
    const entries = (module: string) =>
      w.app.inject({ url: "/internal/games/catalogue?tenant_id=demo", headers: as(module) });
    expect((await entries("screen")).statusCode).toBe(200);
    expect((await entries("bot")).statusCode).toBe(200);
    expect((await entries("notify")).statusCode).toBe(403);
  });
});
