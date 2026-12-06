/**
 * A preview compose writes nothing (#960; README, Composed state): Studio's preview of a draft
 * zone reads what the screens read, but no write of it reaches the database (the outbox is a
 * table there too) or the event stream, so a preview can never use up a milestone or move what
 * the live screens show.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DATABASE_URL, call, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const WRITE =
  /^\s*(INSERT|UPDATE|DELETE|MERGE|TRUNCATE|COPY)\b|\bINSERT\s+INTO\b|\bDELETE\s+FROM\b/i;

const sqlOf = (args: unknown[]): string => {
  const first = args[0];
  if (typeof first === "string") return first;
  const text = (first as { text?: unknown } | null)?.text;
  return typeof text === "string" ? text : "";
};

describe.skipIf(!DATABASE_URL)("a preview compose", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes nothing to the database or the event stream, even past a milestone", async () => {
    // Past the 1,000 hours mark: a live compose of a zone that plays `milestone` would keep it.
    h.sources.gameHours = {
      since: null,
      window_hours: 96,
      games: [{ game_id: "g_demo", name: "Demo Game", player_hours: 900, previous_rank: 1 }],
      others_hours: 300,
      total_hours: 1200,
    };
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
    const zone = (await call(h, "GET", "/api/screen/zones/main", { session: "admin" })).json<
      Record<string, unknown>
    >();
    const draft = {
      ...zone,
      layout_id: "pulse",
      regions: { rail: { widgets: [{ widget: "milestone" }, { widget: "top_games" }] } },
    };
    const streams = [...h.store.streams.values()].reduce((n, s) => n + s.length, 0);
    const sql: string[] = [];
    // Every client of the app's pool is a pg.Client, so this sees each statement the app sends.
    const proto = pg.Client.prototype as unknown as { query: (...a: unknown[]) => unknown };
    const original = proto.query;
    vi.spyOn(proto, "query").mockImplementation(function (this: unknown, ...args: unknown[]) {
      sql.push(sqlOf(args));
      return Reflect.apply(original, this, args);
    });
    const res = await call(h, "POST", "/api/screen/zones/main/preview", {
      session: "admin",
      body: draft,
    });
    vi.restoreAllMocks();
    expect(res.statusCode).toBe(200);
    // The compose did read the database: the spy saw it.
    expect(sql.some((q) => /\bscreen_milestones\b/.test(q))).toBe(true);
    expect(sql.filter((q) => WRITE.test(q))).toEqual([]);
    expect([...h.store.streams.values()].reduce((n, s) => n + s.length, 0)).toBe(streams);
    const kept = await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM screen_milestones",
    );
    expect(kept.rows[0]?.n).toBe(0);
  });
});
