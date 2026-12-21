/**
 * The photo forms' edges (#1341): a page error before the script's stream began, the menu table's
 * largest form, its actions after a row was cleared, Add more pages against the table's
 * categories, and more files than the form takes.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DEMO_MENU_ROWS } from "../src/fake-menu.js";
import { applyCategories } from "../src/menu-rows.js";
import { tableFields, tableOf } from "../src/pages/menu-table.js";
import type { MenuRow } from "../src/reader.js";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import {
  DATABASE_URL,
  TRUNCATE,
  freshDatabase,
  json,
  open,
  seedPizzerias,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { form, upload } from "./forms.js";
import { png } from "./images.js";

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
  await pool.query(TRUNCATE);
  w = await world(pool);
  w.settings.set("demo", { ...DEFAULT_SETTINGS, ai_reader: true });
  ({ pz } = await seedPizzerias(w));
  await w.call("organiser", "PUT", "/api/pizza/reader/key", {
    api_key: "sk-ant-demo-key-0000wxyz",
  });
});

const NDJSON = { accept: "application/x-ndjson" };
const page = () => `/crew/pizzerias/${pz}/read`;
const table = () => `/crew/pizzerias/${pz}/read/table`;
const photo = async (name = "page.png") => ({ name, type: "image/png", bytes: await png() });
const read = (): MenuRow[] => applyCategories(DEMO_MENU_ROWS);
const text = (body: string) => body.replace(/&#39;/g, "'").replace(/&quot;/g, '"');
const rowCount = (body: string) => new Set(body.match(/name="row\[\d+\]\[name\]"/g)).size;
const lines = (body: string) =>
  body
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const posted = (body: string) =>
  (lines(body).at(-1) as { post: { fields: Record<string, string> } }).post.fields;

/** A multipart body by hand: `parts` in order, each a field or a file. */
function multipart(
  url: string,
  parts: ({ name: string; value: string } | { name: string; file: Buffer })[],
  headers: Record<string, string> = {},
  who: string | null = "organiser",
) {
  const b = "----pizzaSweepBoundary";
  const body = Buffer.concat([
    ...parts.flatMap((p) =>
      "file" in p
        ? [
            Buffer.from(
              `--${b}\r\nContent-Disposition: form-data; name="${p.name}"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`,
            ),
            p.file,
            Buffer.from("\r\n"),
          ]
        : [
            Buffer.from(
              `--${b}\r\nContent-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}\r\n`,
            ),
          ],
    ),
    Buffer.from(`--${b}--\r\n`),
  ]);
  return w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      "content-type": `multipart/form-data; boundary=${b}`,
      ...(who === null ? {} : { cookie: `lanstage_session=${who}` }),
      ...headers,
    },
    payload: body,
  });
}

describe.skipIf(!DATABASE_URL)("a page error before the script's stream began", () => {
  it("is answered as without the script, on a menu read", async () => {
    const plain = await upload(w, null, page(), [await photo()]);
    const script = await upload(w, null, page(), [await photo()], {}, "photo", NDJSON);
    expect(plain.statusCode).not.toBe(200);
    expect(script.statusCode).toBe(plain.statusCode);
    expect(String(script.headers["content-type"])).not.toContain("x-ndjson");
  });

  it("is answered as without the script, on a receipt's Try again", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    // A body cut short: the form's own parts cannot be read, before anything is streamed.
    const broken = (headers: Record<string, string>) =>
      w.app.inject({
        method: "POST",
        url: `/hold/${id}/money/read`,
        headers: {
          host: "demo.test",
          cookie: "lanstage_session=pena",
          "content-type": "multipart/form-data; boundary=----cut",
          ...headers,
        },
        payload: `------cut\r\nContent-Disposition: form-data; name="receipt_id"\r\n\r\npr_x`,
      });
    const plain = await broken({});
    const script = await broken(NDJSON);
    expect(plain.statusCode).not.toBe(200);
    expect(script.statusCode).toBe(plain.statusCode);
    expect(String(script.headers["content-type"])).not.toContain("x-ndjson");
  });
});

describe.skipIf(!DATABASE_URL)("the menu table's form", () => {
  it("takes the reader's largest table, 300 rows and 20 notes, in its multipart form", async () => {
    const one = read()[0] as MenuRow;
    const rows = Array.from({ length: 300 }, (_, i) => ({ ...one, number: String(i + 1) }));
    const notes = Array.from({ length: 20 }, (_, i) => ({
      kind: "lunch" as const,
      text: `Lounas ${i}`,
      page: 1,
    }));
    const fields = tableFields({ rows, notes, conflicts: [] });
    const r = await upload(w, "organiser", table(), [], { ...fields, do: "delete:0" });
    expect(r.statusCode).toBe(200);
    expect(rowCount(r.body)).toBe(299);
  });

  it("adds no row past the 300 its form carries, and says so on Add a row", async () => {
    const one = read()[0] as MenuRow;
    const rows = Array.from({ length: 300 }, (_, i) => ({ ...one, number: String(i + 1) }));
    const fields = tableFields({ rows, notes: [], conflicts: [] });
    const r = await upload(w, "organiser", table(), [], { ...fields, do: "add" });
    expect(r.statusCode).toBe(200);
    expect(rowCount(r.body)).toBe(300);
    expect(r.body).toMatch(/<button[^>]*value="add"[^>]*disabled/);
    expect(text(r.body)).toContain("A table holds at most 300 rows");
    expect(r.body).toContain('data-max-rows="300"');
  });

  it("deletes the row it was drawn for when an earlier row was cleared", async () => {
    const fields = tableFields({ rows: read().slice(0, 3), notes: [], conflicts: [] });
    for (const k of ["name", "number", "price"]) fields[`row[0][${k}]`] = "";
    const r = await form(w, "organiser", table(), { ...fields, do: "delete:1" });
    const body = text(r.body);
    expect(rowCount(body)).toBe(1);
    expect(body).toContain("Demo Hawaii");
    expect(body).not.toContain("Demo Kinkku");
  });

  it("merges the rows it was drawn for when an earlier row was cleared", async () => {
    const fields = tableFields({ rows: read().slice(0, 4), notes: [], conflicts: [] });
    for (const k of ["name", "number", "price"]) fields[`row[0][${k}]`] = "";
    const r = await form(w, "organiser", table(), { ...fields, do: "merge:1:2" });
    const body = text(r.body);
    expect(rowCount(body)).toBe(2);
    expect(body).toContain("Demo Kinkku");
    expect(body).not.toContain("Demo Hawaii");
    expect(body).toContain("Demo Kebab");
  });

  it("prices a new page's item by its category priced on an earlier read", async () => {
    const first = read().filter((r) => r.page === 1);
    const fields = tableFields({ rows: first, notes: [], conflicts: [] });
    const deluxe = DEMO_MENU_ROWS.find((r) => r.number === "27") as MenuRow;
    w.reader.menu = [{ ...deluxe, page: 1 }];
    w.reader.menuNotes = [];
    const r = await upload(
      w,
      "organiser",
      table(),
      [await photo()],
      { ...fields, do: "more" },
      "photo",
      NDJSON,
    );
    const back = tableOf(posted(r.body));
    expect(back.rows.find((x) => x.number === "27")).toMatchObject({
      page: 2,
      price_cents: 1390,
      price_from_category: true,
    });
  });

  it("leaves the checked rows' prices alone when an earlier row names a stale category price", async () => {
    const base = DEMO_MENU_ROWS.find((r) => r.number === "21") as MenuRow;
    const kebab = { ...base, category: "Kebabit", category_price_cents: 1490 };
    // The crew moved a mis-read Pizzat row to Kebabit and gave it its own price; its hidden
    // category price is still the one read for Pizzat.
    const rows: MenuRow[] = [
      { ...kebab, number: "1", name: "Fixed", price_cents: 1590, category_price_cents: 1290 },
      { ...kebab, number: "2", name: "Kebab A", price_cents: 1490, price_from_category: true },
      { ...kebab, number: "3", name: "Kebab B", price_cents: 1490, price_from_category: true },
    ];
    const fields = tableFields({ rows, notes: [], conflicts: [] });
    w.reader.menu = [{ ...base, number: "9", name: "Demo Uusi", page: 1 }];
    w.reader.menuNotes = [];
    const r = await upload(
      w,
      "organiser",
      table(),
      [await photo()],
      { ...fields, do: "more" },
      "photo",
      NDJSON,
    );
    const back = tableOf(posted(r.body)).rows;
    expect(back.map((x) => [x.name, x.price_cents])).toEqual([
      ["Fixed", 1590],
      ["Kebab A", 1490],
      ["Kebab B", 1490],
      ["Demo Uusi", 1390],
    ]);
  });

  it("says a menu read takes at most 6 pages when more files than the form takes are sent", async () => {
    const fields = tableFields({ rows: read(), notes: [], conflicts: [] });
    const files = await Promise.all(Array.from({ length: 11 }, () => png()));
    const r = await multipart(table(), [
      { name: "idempotency_key", value: "sweep-files-000001" },
      ...Object.entries(fields).map(([name, value]) => ({ name, value })),
      ...files.map((file) => ({ name: "photo", file })),
      // The submitter comes last, after the file input, as a browser sends it.
      { name: "do", value: "more" },
    ]);
    const body = text(r.body);
    expect(rowCount(body)).toBe(read().length);
    expect(body).toContain("A menu read takes at most 6 pages.");
    expect(w.reader.menuCalls).toEqual([]);
  });
});
