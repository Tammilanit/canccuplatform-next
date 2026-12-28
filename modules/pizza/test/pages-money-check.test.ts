/**
 * The holder's Confirm on the check page (#1696): a price that cannot be read is never left out
 * silently, since the pizza would keep its old price and an exact split would be wrong.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import {
  DATABASE_URL,
  TRUNCATE,
  freshDatabase,
  itemId,
  json,
  open,
  seedPizzerias,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { form, upload, view } from "./forms.js";
import { png } from "./images.js";

let pool: pg.Pool;
let w: World;
let id: string;

beforeAll(async () => {
  if (DATABASE_URL) pool = await freshDatabase();
});
afterAll(async () => {
  if (DATABASE_URL) await pool.end();
});
beforeEach(async () => {
  if (!DATABASE_URL) return;
  await pool.query(TRUNCATE);
  w = await world(pool);
  const { pz } = await seedPizzerias(w);
  id = json(await open(w, "pena", pz)).id as string;
  for (const [who, number] of [
    ["anni", "12"],
    ["mikko", "1"],
  ] as const) {
    await w.call(who, "POST", `/api/pizza/orders/${id}/items`, {
      kind: "menu",
      menu_item_id: await itemId(w, pz, number),
    });
  }
  await w.call("pena", "POST", `/api/pizza/orders/${id}/place`, {});
});

type Price = { item_id: string; price_cents: number | null };
const money = async () => json(await w.call("pena", "GET", `/api/pizza/orders/${id}/money`));
const location = (r: { headers: Record<string, unknown> }) => String(r.headers.location);

describe.skipIf(!DATABASE_URL)("the check page's Confirm", () => {
  it("saves nothing for a price it cannot read and says so; corrected, it saves every price", async () => {
    w.settings.set("demo", { ...DEFAULT_SETTINGS, ai_reader: true });
    await w.call("integrator", "PUT", "/api/pizza/reader/key", {
      api_key: "sk-ant-demo-key-0000wxyz",
    });
    await upload(w, "pena", `/hold/${id}/money/scan`, [
      { name: "receipt.png", type: "image/png", bytes: await png() },
    ]);
    const before = await money();
    const receipt = (before.receipts as { id: string }[])[0]?.id ?? "";
    const [first, second] = before.prices as Price[];
    if (first === undefined || second === undefined) throw new Error("two pizzas expected");
    const fields: Record<string, string> = {
      receipt_id: receipt,
      total: "30.00",
      [`price_${first.item_id}`]: "12.5x",
      [`price_${second.item_id}`]: "11.00",
    };

    const refused = await form(w, "pena", `/hold/${id}/money/check`, fields);
    expect(refused.statusCode).toBe(303);
    const back = new URL(location(refused), "http://x");
    expect(back.pathname).toBe(`/pizza/hold/${id}/money/check`);
    expect(back.searchParams.get("receipt")).toBe(receipt);
    expect(back.searchParams.get("error")).toBe("Type the total in euros, like 38.50.");
    const after = await money();
    expect(after.total_cents).toBeNull();
    expect(after.prices).toEqual(before.prices);
    const page = (await view(w, "pena", location(refused).replace("/pizza", ""))).body;
    expect(page).toContain("Type the total in euros, like 38.50.");

    fields[`price_${first.item_id}`] = "12.50";
    const done = await form(w, "pena", `/hold/${id}/money/check`, fields);
    expect(location(done)).toBe(`/pizza/hold/${id}/money`);
    const saved = await money();
    expect(saved.total_cents).toBe(3000);
    expect(
      Object.fromEntries((saved.prices as Price[]).map((p) => [p.item_id, p.price_cents])),
    ).toEqual({ [first.item_id]: 1250, [second.item_id]: 1100 });
  });

  it("keeps an empty price field's meaning: that pizza keeps its price, the rest are saved", async () => {
    const before = await money();
    const [first, second] = before.prices as Price[];
    if (first === undefined || second === undefined) throw new Error("two pizzas expected");
    const done = await form(w, "pena", `/hold/${id}/money/check`, {
      receipt_id: "",
      total: "30.00",
      [`price_${first.item_id}`]: "",
      [`price_${second.item_id}`]: "11.00",
    });
    expect(location(done)).toBe(`/pizza/hold/${id}/money`);
    const saved = await money();
    expect(saved.total_cents).toBe(3000);
    expect(
      Object.fromEntries((saved.prices as Price[]).map((p) => [p.item_id, p.price_cents])),
    ).toEqual({ [first.item_id]: first.price_cents, [second.item_id]: 1100 });
  });
});
