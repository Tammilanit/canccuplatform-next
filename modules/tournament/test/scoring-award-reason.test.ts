// An award's reason is one line of at most 80 characters (#1208): the page's cap holds on the
// server too, so the reveal's one-line awards frame never gets a reason it cannot draw whole.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { decisionsFrom } from "../src/scoring-input.js";
import { emptyDecisions, mergeReads } from "../src/scoring-sheet.js";
import { suggestionsOf } from "../src/scoring-suggest.js";
import { DATABASE_URL, TRUNCATE, errorCode, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockRoster, lockedHeat, sideOf } from "./scoring-world.js";
import { screen } from "./sheet-fixtures.js";

const award = (key: string, reason: string) => ({
  key,
  award_id: null,
  name: "MVP",
  points: 2,
  reason,
});

test("the AI's grounds pass as a reason, even with the longest numbers a stat can hold", () => {
  const merged = (stat: string) =>
    mergeReads(
      [
        screen("s1", {
          players: [
            { name: "Nova", team: "A", place: 1, stats: { [stat]: Number.MAX_VALUE, deaths: Number.MAX_VALUE }, unsure: false }, // prettier-ignore
            { name: "Pike", team: "B", place: 2, stats: { [stat]: 1, deaths: 1 }, unsure: false },
          ],
          teams: [
            { name: "A", score: Number.MAX_VALUE, place: 1 },
            { name: "B", score: -Number.MAX_VALUE, place: 2 },
          ],
        }),
      ],
      null,
    );
  const grounds = [...suggestionsOf(merged("kills")), ...suggestionsOf(merged("score"))].map(
    (s) => s.grounds,
  );
  expect(new Set(grounds.map((g) => g.split(" ")[1]))).toEqual(
    new Set(["kills,", "points,", "deaths", "to"]),
  );
  for (const g of grounds) {
    const d = decisionsFrom({ awards: [award("e:a", g)] }, emptyDecisions(), {
      kind: "placements",
      sides: [],
    });
    expect(d.awards[0]?.reason).toBe(g);
  }
});

describe.skipIf(!DATABASE_URL)("an award's reason on PUT …/scoring", () => {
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
  });

  test("81 characters answer 400 naming the field; 80 are saved", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    lockRoster(w, s, ["p1", "p2"]);
    const key = `e:${sideOf(w, s, "p2")}`;

    const long = await w.call("mika", "PUT", `${base}/scoring`, {
      awards: [award(key, "x".repeat(81))],
    });
    expect(long.statusCode).toBe(400);
    expect(errorCode(long)).toBe("invalid_request");
    expect((json(long).error as { message: string }).message).toContain("awards[0].reason");

    const line = "y".repeat(80);
    const saved = await w.call("mika", "PUT", `${base}/scoring`, { awards: [award(key, line)] });
    expect(saved.statusCode).toBe(200);
    const sheet = json(await w.call("mika", "GET", `${base}/scoring`));
    const rows = sheet.rows as { key: string; awards: { reason: string }[] }[];
    expect(rows.find((r) => r.key === key)?.awards).toEqual([award(key, line)]);
  });

  // #1253: the page sends the whole list back on every award tap; a reason kept from before the
  // cap must not lock the crew out of adding or removing awards on that match.
  test("a reason saved before the cap stays and goes back as it is; a new long one is refused", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    lockRoster(w, s, ["p1", "p2"]);
    const key = `e:${sideOf(w, s, "p2")}`;
    await w.call("mika", "PUT", `${base}/scoring`, { awards: [award(key, "z")] });
    const old = "o".repeat(120);
    await pool.query(
      `UPDATE tournament_sheets SET decisions = jsonb_set(decisions, '{awards,0,reason}', to_jsonb($1::text))`,
      [old],
    );
    const added = await w.call("mika", "PUT", `${base}/scoring`, {
      awards: [award(key, old), award(key, "Clutch")],
    });
    expect(added.statusCode, added.body).toBe(200);
    const rows = json(added).rows as { key: string; awards: { reason: string }[] }[];
    expect(rows.find((r) => r.key === key)?.awards.map((a) => a.reason)).toEqual([old, "Clutch"]);
    const removed = await w.call("mika", "PUT", `${base}/scoring`, { awards: [award(key, old)] });
    expect(removed.statusCode).toBe(200);
    const moved = await w.call("mika", "PUT", `${base}/scoring`, {
      awards: [award(`e:${sideOf(w, s, "p1")}`, old)],
    });
    expect(errorCode(moved)).toBe("invalid_request");
  });
});
