// In-game names remembered per person per game (contracts/tournament.md, In-game names), on a
// C-collated database: there Postgres's lower() leaves non-ASCII capitals as they are, so a
// name is only matched when the module lowercases it in JS, as the sheet's link keys are (#1253).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, player, png, readerOn, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

interface Row {
  key: string;
  person: { user_id: string | null; name: string } | null;
  state: string;
  screen_name: string | null;
}
const rows = (body: Record<string, unknown>) => body.rows as Row[];

/** A new heat of `who` whose saved score screen shows `names`; the sheet's rows. */
async function heatShowing(w: World, who: string[], names: string[], label: string) {
  const heat = await lockedHeat(w, who, { label });
  w.reader.screen = { players: names.map((n, i) => player(n, i + 1)), teams: [] };
  const shot = json(await upload(w, "mika", `${heat.base}/score-screens`, await png())).screen as {
    id: string;
  };
  await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
  return heat;
}

const sheetRows = async (w: World, base: string) =>
  rows(json(await w.call("mika", "GET", `${base}/scoring`)));

const namesInDb = async () =>
  (await pool.query(`SELECT user_id, name FROM tournament_game_names ORDER BY user_id`)).rows.map(
    (r: { user_id: string; name: string }) => [r.user_id, r.name],
  );

describe.skipIf(!DATABASE_URL)("in-game names with non-ASCII capitals (C collation)", () => {
  beforeAll(async () => {
    pool = await freshDatabase({ collation: "C" });
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    await readerOn(w);
  });

  test("relinking a name to someone else moves it: the old link goes, no unique-index failure", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["ÄIJÄ", "Player 2"], "One");
    const first = await w.call("mika", "PUT", `${base}/scoring`, { links: { äijä: "u_p1" } });
    expect(first.statusCode).toBe(200);
    const next = await heatShowing(w, ["p1", "p2"], ["ÄIJÄ", "Player 1"], "Two");
    const moved = await w.call("mika", "PUT", `${next.base}/scoring`, { links: { äijä: "u_p2" } });
    expect(moved.statusCode).toBe(200);
    expect(await namesInDb()).toEqual([["u_p2", "ÄIJÄ"]]);
  });

  test("a remembered name with non-ASCII capitals is recognised on the next sheet", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["ÖRKKI", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { örkki: "u_p1" } });
    const next = await heatShowing(w, ["p1", "p2"], ["ÖRKKI", "Player 2"], "Two");
    const second = await sheetRows(w, next.base);
    expect(second.find((r) => r.person?.user_id === "u_p1")).toMatchObject({
      screen_name: "ÖRKKI",
    });
    expect(second.some((r) => r.key === "s:örkki")).toBe(false);
  });

  test("removing a wrong link forgets the name, so the next screenshot no longer matches them", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["ÄIJÄ", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { äijä: "u_p1" } });
    const removed = await w.call("mika", "PUT", `${base}/scoring`, { links: { äijä: null } });
    expect(removed.statusCode).toBe(200);
    expect(await namesInDb()).toEqual([]);
    const next = await heatShowing(w, ["p1", "p2"], ["ÄIJÄ", "Player 2"], "Two");
    const second = await sheetRows(w, next.base);
    expect(second.find((r) => r.key === "s:äijä")).toMatchObject({ state: "suspicious" });
  });

  test("two links in one PUT: a name passed on does not wipe the name just saved", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["Bar", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { bar: "u_p1" } });
    const next = await heatShowing(w, ["p1", "p2"], ["Foo", "Bar"], "Two");
    const both = await w.call("mika", "PUT", `${next.base}/scoring`, {
      links: { foo: "u_p1", bar: "u_p2" },
    });
    expect(both.statusCode).toBe(200);
    expect(await namesInDb()).toEqual([
      ["u_p1", "Foo"],
      ["u_p2", "Bar"],
    ]);
  });

  test("removing a link keeps the person's other name in the game", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["NOVA_x", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { nova_x: "u_p1" } });
    // A link made and removed on a later sheet never stood for their remembered name.
    const next = await heatShowing(w, ["p1", "p2"], ["Zed", "Player 2"], "Two");
    await w.call("mika", "PUT", `${next.base}/scoring`, { links: { zed: "u_p1" } });
    await pool.query(`UPDATE tournament_game_names SET name = 'NOVA_x', name_key = 'nova_x'`);
    await w.call("mika", "PUT", `${next.base}/scoring`, { links: { zed: null } });
    expect(await namesInDb()).toEqual([["u_p1", "NOVA_x"]]);
  });

  test("Äxe and äxe are one name: linking it to a second person moves it", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["Äxe", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { äxe: "u_p1" } });
    const next = await heatShowing(w, ["p1", "p2"], ["äxe", "Player 1"], "Two");
    const moved = await w.call("mika", "PUT", `${next.base}/scoring`, { links: { äxe: "u_p2" } });
    expect(moved.statusCode).toBe(200);
    expect(await namesInDb()).toEqual([["u_p2", "äxe"]]);
  });

  test("a sheet finds the remembered person by either spelling", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["Äxe", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { äxe: "u_p1" } });
    for (const [spelling, label] of [
      ["äxe", "Two"],
      ["ÄXE", "Three"],
    ] as const) {
      const next = await heatShowing(w, ["p1", "p2"], [spelling, "Player 2"], label);
      const found = (await sheetRows(w, next.base)).find((r) => r.person?.user_id === "u_p1");
      expect(found).toMatchObject({ screen_name: spelling });
    }
  });

  test("the table keys a name as the code does: another spelling of it is the same name", async () => {
    const { base } = await heatShowing(w, ["p1", "p2"], ["Äxe", "Player 2"], "One");
    await w.call("mika", "PUT", `${base}/scoring`, { links: { äxe: "u_p1" } });
    const { rows } = await pool.query(`SELECT name, name_key, game_key FROM tournament_game_names`);
    expect(rows).toMatchObject([{ name: "Äxe", name_key: "äxe" }]);
    const game = (rows[0] as { game_key: string }).game_key;
    const second = pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ('demo', 'u_p2', $1, 'äxe', 'äxe', now())`,
      [game],
    );
    await expect(second).rejects.toMatchObject({ code: "23505" });
  });
});
