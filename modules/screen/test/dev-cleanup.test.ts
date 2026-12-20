// The test-run cleanup's screen part (#1034; contracts/screen.md, Dev only): the run's art cache
// entries and Screen's copies of its agenda items and overrides go; another cup's stay.
import { createHash } from "node:crypto";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { DATABASE_URL, SERVICE_KEY, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const SCOPE = {
  tournament_id: "tn_test",
  session_ids: [],
  run_ids: [],
  match_ids: [],
  user_ids: [],
  sim_user_ids: [],
  event_ids: [],
  agenda_event_ids: [],
  agenda_item_ids: ["it_test"],
  art_urls: ["/files/alpha/tournament/art/test.png"],
  override_ids: ["ov_test"],
};
const cover = (url: string) =>
  `t:alpha:screen:art:cover:${createHash("sha256").update(url).digest("hex")}`;

describe.skipIf(!DATABASE_URL)("the dev-only test-run cleanup", () => {
  let h: Harness;
  const dev = (path: string, module = "tournament", payload: object = SCOPE) =>
    h.app.inject({
      method: "POST",
      url: `/internal/screen/dev/${path}?tenant_id=alpha`,
      headers: {
        host: "screen:8080",
        ...new ServiceIdentity({ module, key: SERVICE_KEY }).headers("screen"),
      },
      payload,
    });

  afterEach(async () => {
    await h.close();
  });
  afterAll(() => undefined);

  it("is refused outside dev (no such path) and for any caller but the tournament", async () => {
    h = await harness();
    expect((await dev("cleanup")).statusCode).toBe(404);
    expect((await dev("residue")).statusCode).toBe(404);
    await h.close();
    h = await harness({ devTools: true });
    expect((await dev("cleanup", "moments")).statusCode).toBe(403);
  });

  it("drops the run's art entries and copies, never another cup's", async () => {
    h = await harness({ devTools: true });
    const other = "/files/alpha/tournament/art/demo.png";
    await h.kv.set(cover(SCOPE.art_urls[0] ?? ""), JSON.stringify({ id: "a1" }), 60_000);
    await h.kv.set(cover(other), JSON.stringify({ id: "a1" }), 60_000);
    await h.pool.query(
      `INSERT INTO screen_agenda_items (tenant_id, id, status, revision) VALUES
       ('alpha', 'it_test', 'scheduled', 1), ('alpha', 'it_demo', 'scheduled', 1)`,
    );
    await h.pool.query(
      `INSERT INTO screen_claims (tenant_id, override_id, event_id) VALUES
       ('alpha', 'ov_test', 'e1'), ('alpha', 'ov_demo', 'e2')`,
    );
    expect((await dev("residue")).json()).toEqual({
      left: { art_covers: 1, screen_agenda_items: 1, screen_claims: 1 },
    });
    const r = await dev("cleanup");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      removed: { art_covers: 1, screen_agenda_items: 1, screen_claims: 1 },
    });
    expect(await h.kv.get(cover(other))).not.toBeNull();
    const items = await h.pool.query(`SELECT id FROM screen_agenda_items`);
    expect(items.rows).toEqual([{ id: "it_demo" }]);
    const claims = await h.pool.query(`SELECT override_id FROM screen_claims`);
    expect(claims.rows).toEqual([{ override_id: "ov_demo" }]);
    expect((await dev("residue")).json()).toEqual({ left: {} });
    expect((await dev("cleanup")).json()).toEqual({ removed: {} });
  });

  // #1084: a claim copied before Moments named its override still goes, by what it is about.
  it("drops claims of the run's events and refs that the override ids miss", async () => {
    h = await harness({ devTools: true });
    const scope = {
      ...SCOPE,
      session_ids: ["ts_test"],
      match_ids: ["tm_test"],
      sim_user_ids: ["sim-run1-1"],
      event_ids: ["ev_board"],
      agenda_event_ids: ["ev_item"],
      override_ids: [],
    };
    const claim = (id: string, source: object, content: object = {}) =>
      h.pool.query(
        `INSERT INTO screen_claims (tenant_id, override_id, override, event_id) VALUES ('alpha', $1, $2, 'e')`, // prettier-ignore
        [id, { id, source, content }],
      );
    await claim("ov_board", { module: "tournament", event_id: "ev_board", ref: null });
    await claim("ov_item", { module: "agenda", event_id: "ev_item", ref: null });
    await claim("ov_story", { module: "moments", event_id: null, ref: "item:it_test" });
    await claim("ov_round", { module: "moments", event_id: null, ref: "round:ts_test:2" });
    await claim("ov_match", { module: "tournament", event_id: "ev_x", ref: "tm_test" });
    await claim("ov_demo", { module: "tournament", event_id: "ev_demo", ref: "tm_demo" });
    // Only the residue's second path finds it: its text names a simulated player.
    await claim("ov_odd", { module: "moments", event_id: null, ref: null }, { names: ["sim-run1-1"] }); // prettier-ignore
    const r = await dev("cleanup", "tournament", scope);
    expect(r.json()).toEqual({ removed: { screen_claims: 5 } });
    const claims = await h.pool.query(`SELECT override_id FROM screen_claims ORDER BY 1`);
    expect(claims.rows).toEqual([{ override_id: "ov_demo" }, { override_id: "ov_odd" }]);
    expect((await dev("residue", "tournament", scope)).json()).toEqual({ left: { screen_claims: 1 } }); // prettier-ignore
  });
});
