// The items the test-run cleanup dropped from moments' copy of the agenda (#1191): agenda drops
// them later, at a new version, so until then a read of the same version (a late `agenda.*` event,
// the tick's first read after a restart) must not bring them back for the tick to fire again.
import { ServiceIdentity } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { agendaItems } from "../src/scene-store.js";
import { type AppWorld, SERVICE_KEY, appWorld } from "./app.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { ITEM, TABLES, kit } from "./story-kit.js";

let pool: pg.Pool;
let w: AppWorld;

const SCOPE = {
  tournament_id: "tn_test",
  session_ids: [],
  match_ids: [],
  event_ids: [],
  run_ids: [],
  user_ids: [],
  sim_user_ids: [],
  agenda_event_ids: [],
  agenda_item_ids: ["ai_test"],
  art_urls: [],
  override_ids: [],
};

async function dev(path: "cleanup" | "residue") {
  const caller = new ServiceIdentity({ module: "tournament", key: SERVICE_KEY });
  const r = await w.app.inject({
    method: "POST",
    url: `/internal/moments/dev/${path}?tenant_id=demo`,
    headers: { host: "moments:8080", ...caller.headers("moments") },
    payload: SCOPE,
  });
  return r.json<Record<string, Record<string, number>>>();
}

const TEST_ITEM = { ...ITEM, id: "ai_test" };
const DEMO_ITEM = { ...ITEM, id: "it_demo" };
const OTHER_ITEM = { ...ITEM, id: "it_other" };

const items = async () => (await w.tx("demo", (c) => agendaItems(c))).map((i) => i.id);
const dropped = async () => {
  const { rows } = await pool.query<{ d: string[] | null }>(
    `SELECT data->'dropped' AS d FROM moments_sources WHERE kind = 'agenda'`,
  );
  return rows[0]?.d;
};

describe.skipIf(!DATABASE_URL)("the agenda copy's dropped items", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES}, moments_rule_retries`);
    w = await appWorld(pool, { devTools: true });
    await kit(w).agenda([TEST_ITEM, DEMO_ITEM]);
    expect((await dev("cleanup")).removed).toMatchObject({ agenda_items: 1 });
  });

  test("a read of the same version that still lists a dropped item keeps it out", async () => {
    expect(await dropped()).toEqual(["ai_test"]);
    await kit(w).agenda([TEST_ITEM, DEMO_ITEM, OTHER_ITEM]);
    expect(await items()).toEqual(["it_demo", "it_other"]);
    expect(await dropped()).toEqual(["ai_test"]);
    // The id the copy remembers is not the run's residue.
    expect((await dev("residue")).left).toEqual({});
  });

  test("an agenda without the item clears it from dropped; the other items stay", async () => {
    await kit(w).agenda([DEMO_ITEM, OTHER_ITEM], 2);
    expect(await items()).toEqual(["it_demo", "it_other"]);
    expect(await dropped()).toBeNull();
    // Agenda's removal has come: the id is an agenda item like any other again.
    await kit(w).agenda([TEST_ITEM, DEMO_ITEM], 3);
    expect(await items()).toEqual(["ai_test", "it_demo"]);
  });

  test("a second cleanup keeps what the first dropped", async () => {
    await kit(w).agenda([TEST_ITEM, DEMO_ITEM, { ...ITEM, id: "ai_test2" }]);
    expect(await items()).toEqual(["it_demo", "ai_test2"]);
    SCOPE.agenda_item_ids = ["ai_test2"];
    try {
      expect((await dev("cleanup")).removed).toMatchObject({ agenda_items: 1 });
    } finally {
      SCOPE.agenda_item_ids = ["ai_test"];
    }
    expect(await dropped()).toEqual(["ai_test", "ai_test2"]);
    expect(await items()).toEqual(["it_demo"]);
  });

  test("a newer version that still lists the item keeps it out; an older one changes nothing", async () => {
    // Another edit of the agenda came before its removal of the item.
    await kit(w).agenda([TEST_ITEM, DEMO_ITEM, OTHER_ITEM], 2);
    expect(await items()).toEqual(["it_demo", "it_other"]);
    await kit(w).agenda([DEMO_ITEM], 1);
    expect(await items()).toEqual(["it_demo", "it_other"]);
    expect(await dropped()).toEqual(["ai_test"]);
  });
});
