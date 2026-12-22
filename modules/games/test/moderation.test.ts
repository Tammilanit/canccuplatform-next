import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { handlePlatformEvent, handleTenantEvent } from "../src/consumer.js";
import { refresh } from "../src/refresh.js";
import {
  ARENA,
  DATABASE_URL,
  KART,
  PAINTER,
  PILOTS,
  RACING,
  STAND_IN,
  freshDatabase,
  scalar,
  types,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { readFile } from "node:fs/promises";

interface G {
  id: string;
  name: string;
  status: string;
  revision: number;
  merged_into?: string;
  discord: { application_ids: string[]; name_aliases: string[] };
}
const ids = (games: G[]) => games.map((g) => g.id);

describe.skipIf(!DATABASE_URL)("moderating the catalogue", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(
      "TRUNCATE games_entries, games_event, games_outbox, games_outbox_tenants, games_tenants, games_list",
    );
    await pool.query("UPDATE games_list_state SET version = 0");
    w = await world(pool);
    await w.refresh();
  });

  const list = async (host = "demo.test", q = "") =>
    (
      await w.call("admin", "GET", `/api/games/catalogue?include_hidden=true${q}`, undefined, host)
    ).json<{
      featured: string[];
      games: G[];
    }>();
  const active = async (host = "demo.test") =>
    ids(
      (await w.call(null, "GET", "/api/games/catalogue", undefined, host)).json<{ games: G[] }>()
        .games,
    );

  it("ignores and un-ignores a game: audited, its events, never back by its activity (E4)", async () => {
    await w.counted("demo", [{ application_id: null, name: "Racing League" }]);
    expect(
      (await w.call("member", "PUT", `/api/games/catalogue/${PAINTER}/ignored`)).statusCode,
    ).toBe(403);
    // The crew's right alone is enough; the tool had never been played here.
    const r = await w.call("crew", "PUT", `/api/games/catalogue/${PAINTER}/ignored`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: PAINTER, status: "hidden" });
    await w.counted("demo", [{ application_id: "100000000000000006", name: "Pixel Painter" }]);
    await w.counted("demo", [{ application_id: null, name: "pixel painter studio" }]);
    expect(await active()).toEqual([RACING]);
    expect((await w.call(null, "GET", `/api/games/catalogue/${PAINTER}`)).statusCode).toBe(404);
    expect((await w.call("crew", "GET", `/api/games/catalogue/${PAINTER}`)).statusCode).toBe(200);
    // A hidden game's events never carry the game.
    const hidden = w.events().filter((e) => e.type !== "games.game.added");
    expect(types(hidden)).toEqual(["games.game.ignored", "games.game.changed"]);
    expect(hidden[1]?.data).toMatchObject({
      game_id: PAINTER,
      status: "hidden",
      changed: ["status"],
    });
    expect(JSON.stringify(hidden)).not.toContain("Pixel Painter");

    const back = await w.call("crew", "DELETE", `/api/games/catalogue/${PAINTER}/ignored`);
    expect(back.json()).toMatchObject({ id: PAINTER, status: "active" });
    expect((await active()).sort()).toEqual([RACING, PAINTER].sort());
    expect(types(w.events()).slice(-2)).toEqual(["games.game.unignored", "games.game.changed"]);
    expect(w.audit.map((a) => [a.action, a.actor_user_id, a.target.id])).toEqual([
      ["games.game.ignored", "u_crew", PAINTER],
      ["games.game.unignored", "u_crew", PAINTER],
    ]);
  });

  it("lets PATCH hide and show a game, and edit it with its revision", async () => {
    await w.counted("demo", [{ application_id: null, name: "Racing League" }]);
    const hide = await w.call("crew", "PATCH", `/api/games/catalogue/${RACING}`, {
      revision: 1,
      status: "hidden",
    });
    expect(hide.json()).toMatchObject({ status: "hidden", revision: 2 });
    expect(
      (await w.call("crew", "PATCH", `/api/games/catalogue/${RACING}`, { revision: 2, name: "X" }))
        .statusCode,
    ).toBe(403);
    const show = await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
      revision: 2,
      status: "active",
      name: "Racing League (LAN)",
      discord: { application_ids: [], name_aliases: ["RLL"] },
    });
    expect(show.statusCode).toBe(200);
    expect(show.json()).toMatchObject({
      name: "Racing League (LAN)",
      status: "active",
      discord: { name_aliases: ["Racing League", "Racing League Online", "RLL"] },
    });
    const stale = await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
      revision: 1,
      name: "Y",
    });
    expect(stale.json()).toMatchObject({ error: { code: "version_conflict" } });
    const taken = await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
      revision: 4,
      discord: { application_ids: ["100000000000000002"], name_aliases: [] },
    });
    expect(taken.json()).toMatchObject({ error: { code: "identifier_taken" } });
  });

  it("hides and shows by status alone a listed game that has not entered the event", async () => {
    const show = await w.call("crew", "PATCH", `/api/games/catalogue/${KART}`, {
      revision: 1,
      status: "active",
    });
    expect(show.statusCode).toBe(200);
    expect(show.json()).toMatchObject({ id: KART, status: "active" });
    const unignore = await w.call("crew", "DELETE", `/api/games/catalogue/${KART}/ignored`);
    expect(unignore.statusCode).toBe(200);
    expect(unignore.json()).toMatchObject({ id: KART, status: "active" });
    expect(types(w.events())).toEqual([]);
    const hide = await w.call("crew", "PATCH", `/api/games/catalogue/${KART}`, {
      revision: 1,
      status: "hidden",
    });
    expect(hide.statusCode).toBe(200);
    expect(hide.json()).toMatchObject({ id: KART, status: "hidden" });
    expect(
      (
        await w.call("crew", "PATCH", "/api/games/catalogue/g_199999999999999999", {
          revision: 1,
          status: "hidden",
        })
      ).statusCode,
    ).toBe(404);
  });

  it("merges a game into another for good: its activities count there (E5 A)", async () => {
    await w.counted("demo", [
      { application_id: null, name: "Racing League" },
      { application_id: null, name: "Space Pilots" },
    ]);
    const r = await w.call("moderator", "POST", `/api/games/catalogue/${PILOTS}/merge`, {
      into: RACING,
      revision: 1,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json<G>().discord.application_ids).toEqual([
      "100000000000000001",
      "100000000000000002",
    ]);
    expect(await active()).toEqual([RACING]);
    const merged = await w.call(null, "GET", `/api/games/catalogue/${PILOTS}`);
    expect(merged.json()).toMatchObject({ status: "merged", merged_into: RACING });
    await w.counted("demo", [{ application_id: "100000000000000002", name: "Space Pilots" }]);
    expect(await active()).toEqual([RACING]);
    expect(types(w.events()).at(-1)).toBe("games.game.merged");
    const again = await w.call("moderator", "PATCH", `/api/games/catalogue/${PILOTS}`, {
      revision: 2,
      name: "X",
    });
    expect(again.json()).toMatchObject({ error: { code: "game_merged" } });
    await w.call("crew", "PUT", `/api/games/catalogue/${KART}/ignored`);
    const intoHidden = await w.call("moderator", "POST", `/api/games/catalogue/${RACING}/merge`, {
      into: KART,
      revision: 2,
    });
    expect(intoHidden.json()).toMatchObject({ error: { code: "game_not_active" } });
  });

  it("keeps an archived event's catalogue read-only (E9)", async () => {
    const r = await w.call(
      "admin",
      "PUT",
      `/api/games/catalogue/${PAINTER}/ignored`,
      undefined,
      "archived.test",
    );
    expect(r.json()).toMatchObject({ error: { code: "event_archived" } });
    await w.counted("archived", [{ application_id: null, name: "Racing League" }]);
    expect(await scalar(pool, "SELECT count(*)::int FROM games_outbox")).toBe(0);
  });

  it("clones entries, Main games, the ignore list, merges and a snapshot of the order (D6 A)", async () => {
    await w.counted(
      "demo",
      ["Racing League", "Space Pilots", "Tactical Arena"].map((name) => ({
        application_id: null,
        name,
      })),
    );
    await w.call("admin", "PUT", "/api/games/featured", { game_ids: [ARENA] });
    await w.call("admin", "PUT", `/api/games/catalogue/${PAINTER}/ignored`);
    await w.call("admin", "POST", `/api/games/catalogue/${PILOTS}/merge`, {
      into: RACING,
      revision: 1,
    });
    w.played.set("demo", new Map([[RACING, 50]]));
    const cloned = {
      id: "c1",
      type: "tenants.tenant.cloned",
      source: "tenants",
      tenant: "two",
      data: { source_tenant_id: "demo" },
    } as unknown as Event;
    await withTenant("two", () => handleTenantEvent(w.deps, cloned));
    const two = await list("two.test");
    expect(two.featured).toEqual([ARENA]);
    expect(two.games.map((g) => [g.id, g.status])).toEqual([
      [ARENA, "active"],
      [RACING, "active"],
      [PAINTER, "hidden"],
      [PILOTS, "merged"],
    ]);
    const snapshot = await w.tx(
      "two",
      async (c) => (await c.query("SELECT snapshot FROM games_event", [])).rows[0],
    );
    expect(snapshot).toEqual({ snapshot: [ARENA, RACING] });
    // At least once: a second delivery copies nothing again.
    await withTenant("two", () => handleTenantEvent(w.deps, cloned));
    expect((await list("two.test")).games).toHaveLength(4);
  });

  it("deletes a deleted event's rows and nothing of another's", async () => {
    await w.counted("demo", [{ application_id: null, name: "Racing League" }]);
    await w.counted("two", [{ application_id: null, name: "Racing League" }]);
    const deleted = {
      id: "d1",
      type: "tenants.tenant.deleted",
      source: "tenants",
      data: { tenant_id: "demo" },
    } as unknown as Event;
    await handlePlatformEvent(w.deps, deleted);
    expect(await active()).toEqual([]);
    expect(await active("two.test")).toEqual([RACING]);
  });

  it("renames entries from Discord's new list, an organiser's name kept (E6 A)", async () => {
    await w.counted("demo", [
      { application_id: null, name: "Racing League" },
      { application_id: null, name: "Space Pilots" },
    ]);
    await w.call("moderator", "PATCH", `/api/games/catalogue/${PILOTS}`, {
      revision: 1,
      name: "Pilots!",
    });
    const raw = JSON.parse(await readFile(STAND_IN, "utf8")) as [
      { name: string },
      { name: string },
    ];
    raw[0].name = "Racing League II";
    raw[1].name = "Space Pilots Remastered";
    const r = await refresh(w.deps, () => Promise.resolve(raw));
    expect(r).toMatchObject({ ok: true, changed: true, version: 2 });
    const names = (await list()).games.map((g) => g.name).sort();
    expect(names).toEqual(["Pilots!", "Racing League II"]);
    expect(types(w.events()).at(-1)).toBe("games.game.changed");
  });
});
