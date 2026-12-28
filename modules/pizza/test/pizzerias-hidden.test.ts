/**
 * A hidden pizzeria has a way back in the pages, as the API has (`PATCH hidden: false`): the crew's
 * Pizzerias and menus list holds the hidden ones in a closed "Hidden" group at its end, each with
 * "Show again" (#1698).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DATABASE_URL, freshDatabase, seedPizzerias, world } from "./helpers.js";
import { form, view } from "./forms.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
let pz: string;

beforeAll(async () => {
  if (DATABASE_URL) pool = await freshDatabase();
});
afterAll(async () => {
  if (DATABASE_URL) await pool.end();
});
beforeEach(async () => {
  if (!DATABASE_URL) return;
  await pool.query(
    "TRUNCATE pizza_pizzerias, pizza_menu_entries, pizza_idempotency, pizza_tenants CASCADE",
  );
  w = await world(pool);
  ({ pz } = await seedPizzerias(w));
});

const location = (r: { headers: Record<string, unknown> }) => String(r.headers.location);

describe.skipIf(!DATABASE_URL)("hidden pizzerias", () => {
  it("lists hidden pizzerias in a closed group at the end, each with Show again", async () => {
    await form(w, "menus", `/crew/pizzerias/${pz}`, { do: "hide" });
    const list = (await view(w, "menus", "/crew/pizzerias")).body;
    const group = list.slice(list.indexOf('<details class="pizza-details pizza-hidden-group">'));
    expect(group).toMatch(
      /^<details class="pizza-details pizza-hidden-group">\s*<summary[^>]*>\s*Hidden · 1\s*<\/summary>/,
    );
    expect(group).toContain(">Demo Pizzeria<");
    expect(group).toContain(`action="/pizza/crew/pizzerias/${pz}"`);
    expect(group).toMatch(/name="do"\s+value="show"/);
    expect(group).toMatch(/>\s*Show again\s*<\/button>/);
    expect(list.indexOf("pizza-hidden-group")).toBeGreaterThan(list.indexOf("lanstage-list"));
    const r = await form(w, "menus", `/crew/pizzerias/${pz}`, { do: "show" });
    expect(location(r)).toBe("/pizza/crew/pizzerias");
    const after = (await view(w, "menus", "/crew/pizzerias")).body;
    expect(after).toContain(">Demo Pizzeria<");
    expect(after).not.toContain("pizza-hidden-group");
  });
});
