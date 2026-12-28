/**
 * The crew's pages (mockups 10, 11 A–C, 17 A and B) on the server: the day's orders with what
 * needs the crew, stepping in with a reason, the history; pizzerias and the menu CSV's preview,
 * apply and download; Food settings through admin's settings API; who may open which.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { pageProblems } from "@lanstage/ui";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import { SPEC_MENU } from "./fixtures.js";
import {
  DATABASE_URL,
  freshDatabase,
  itemId,
  json,
  open,
  closesAt,
  seedPizzerias,
  world,
} from "./helpers.js";
import { form, view } from "./forms.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
let pz: string;
let grill: string;
let id: string;

beforeAll(async () => {
  if (DATABASE_URL) pool = await freshDatabase();
});
afterAll(async () => {
  if (DATABASE_URL) await pool.end();
});
beforeEach(async () => {
  if (!DATABASE_URL) return;
  await pool.query(
    "TRUNCATE pizza_receipts, pizza_paid, pizza_pay_details, pizza_reader_keys, pizza_reads, pizza_due, pizza_crew, pizza_pizzerias, pizza_menu_entries, pizza_orders, pizza_items, pizza_order_log, pizza_idempotency, pizza_outbox, pizza_outbox_tenants, pizza_tenants",
  );
  w = await world(pool);
  ({ pz, grill } = await seedPizzerias(w));
  id = json(await open(w, "pena", pz)).id as string;
  await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
    kind: "menu",
    menu_item_id: await itemId(w, pz, "1"),
    comment: "one is for a friend",
  });
});

const location = (r: { headers: Record<string, unknown> }) => String(r.headers.location);
const order = async () => json(await w.call("crew", "GET", `/api/pizza/orders/${id}`));

describe.skipIf(!DATABASE_URL)("the crew's Food page", () => {
  it("wears each person's own look, and nobody's before they pick one (#1600)", async () => {
    const light = await view(w, "lightcrew", "/crew");
    expect(light.body).toContain('<html lang="en" data-lanstage-look="light">');
    expect((await view(w, "crew", "/crew")).body).toContain('<html lang="en">');
  });

  it("lists the day's orders with what needs the crew, on the desk and on a phone", async () => {
    await w.call("pena", "POST", `/api/pizza/orders/${id}/close`);
    await w.call("pena", "POST", `/api/pizza/orders/${id}/release`);
    const r = await view(w, "crew", "/crew");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("Demo Pizzeria");
    expect(r.body).toContain("Closed · Nobody holds it");
    expect(r.body).toContain("Needs you · 1");
    // Amendment 4: one day schedule by call time on the desk and on a phone, no table or cards.
    expect(r.body).toMatch(/<ol class="pizza-schedule"/);
    expect(r.body).not.toContain("pizza-desk");
    expect(r.body).not.toContain('type="date"');
    expect(r.body).toContain(`href="/pizza/crew/orders/${id}"`);
    expect(r.body).toContain('aria-current="page"');
  });

  // #782 B0: every state chip says what it means, in a tooltip, on the crew's pages.
  it("gives each state and count chip a tooltip, on the day and on one order", async () => {
    await w.call("pena", "POST", `/api/pizza/orders/${id}/close`);
    await w.call("pena", "POST", `/api/pizza/orders/${id}/release`);
    const day = (await view(w, "crew", "/crew")).body;
    expect(pageProblems(day)).toEqual([]);
    expect(day).toContain("Orders that wait for the crew");
    const one = (await view(w, "crew", `/crew/orders/${id}`)).body;
    expect(pageProblems(one)).toEqual([]);
    expect(one).toContain("Nobody holds this order");
  });

  it("puts the day's orders in call time order, with the day in the event's format (C1)", async () => {
    // Anni holds it: one person holds one order at a time.
    const other = json(await open(w, "anni", grill, { closes_at: closesAt(w, 30) })).id as string;
    const r = await view(w, "crew", "/crew");
    const rows = r.body.slice(r.body.indexOf('<ol class="pizza-schedule"'));
    expect(rows.indexOf(`/pizza/crew/orders/${other}`)).toBeLessThan(
      rows.indexOf(`/pizza/crew/orders/${id}`),
    );
    expect(r.body).toMatch(/<time class="pizza-schedule__time"[^>]*>18:30<\/time>/);
    expect(r.body).toMatch(/aria-current="page"[^>]*>\s*\w{3} \d{1,2}\.\d{1,2}\.\s*</);
    // The shell fits the tabs to a phone's row, the rest behind "N more" (#1671); Food's own
    // sheet once made the row scroll instead, which cut "Settings" in half.
    const css = await w.app.inject({ url: "/static/crew.css", headers: { host: "demo.test" } });
    expect(css.statusCode).toBe(200);
    expect(css.body).not.toContain("lanstage-tabs");
  });

  it("parts Settings and one order's page by headings, never a frame per section (C2, C3)", async () => {
    const settings = await view(w, "organiser", "/crew/settings");
    expect(settings.statusCode).toBe(200);
    expect(settings.body).not.toContain("lanstage-card");
    expect(settings.body).toMatch(/<h2 class="pizza-part__title">/);
    const one = await view(w, "crew", `/crew/orders/${id}`);
    expect(one.body).not.toContain("lanstage-card");
    expect(one.body).toMatch(/<h2 class="pizza-part__title">/);
  });

  it("shows one order's people with their comments, and its history", async () => {
    const r = await view(w, "crew", `/crew/orders/${id}`);
    expect(r.body).toContain("Order 1 · Demo Pizzeria");
    expect(r.body).toContain("Anni");
    expect(r.body).toContain("comment: one is for a friend");
    expect(r.body).toContain("Opened by Pena");
    expect(r.body).toContain("Pizza added by Anni");
    expect(r.body).toContain("Take over");
    // #1672: the step-in hint names the history the page shows, not the audit log.
    expect(r.body).toContain(
      "it asks why, and the step shows in the history below with your name.",
    );
    expect(r.body).not.toContain("audit log");
  });

  it("steps in with a reason that reaches the audit log, marking arrived included", async () => {
    await w.call("pena", "POST", `/api/pizza/orders/${id}/place`);
    const r = await form(w, "crew", `/crew/orders/${id}`, {
      step: "arrive",
      reason: "The delivery asked at the door",
      pickup: "Info desk",
    });
    expect(location(r)).toBe(`/pizza/crew/orders/${id}`);
    const o = await order();
    expect(o.state).toBe("arrived");
    expect(o.pickup).toBe("Info desk");
    expect(w.audit.at(-1)).toMatchObject({
      action: "pizza.order.arrived",
      reason: "The delivery asked at the door",
    });
    expect((await view(w, "crew", `/crew/orders/${id}`)).body).toContain(
      "Here, said Crew · Info desk",
    );
  });

  it("cancels a called-in order with the crew's words", async () => {
    await w.call("pena", "POST", `/api/pizza/orders/${id}/place`);
    await form(w, "crew", `/crew/orders/${id}`, { step: "cancel", reason: "Wrong pizzeria" });
    const o = await order();
    expect(o.state).toBe("cancelled");
    expect(o.cancel_reason).toBe("Wrong pizzeria");
  });

  it("is the crew's: a member gets a refusal, a menu writer the menus", async () => {
    expect((await view(w, "anni", "/crew")).statusCode).toBe(403);
    expect((await view(w, "anni", `/crew/orders/${id}`)).statusCode).toBe(403);
    const r = await view(w, "menus", "/crew");
    expect(location(r)).toBe("/pizza/crew/pizzerias");
  });

  // contracts/notify.md: organiser pages keep the event's language whatever the person chose.
  it("keeps the event's language, not the person's own lanstage_lang (#1601)", async () => {
    const crew = (lang: string) =>
      w.app.inject({
        method: "GET",
        url: "/crew",
        headers: { host: "demo.test", cookie: `lanstage_session=crew; lanstage_lang=${lang}` },
      });
    const plain = await view(w, "crew", "/crew");
    const r = await crew("fi");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("Today&#39;s food orders");
    const same = (b: string) => b.replace(/value="[^"]*"/g, "").replace(/lanstage-tip-\d+/g, "");
    expect(same(r.body)).toBe(same(plain.body));
    w.languages.set("demo", "fi");
    expect((await crew("en")).body).toContain("Päivän ruokatilaukset");
  });
});

describe.skipIf(!DATABASE_URL)("pizzerias and menus", () => {
  it("lists the pizzerias with their menus' size and web page", async () => {
    const r = await view(w, "menus", "/crew/pizzerias");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("Demo Pizzeria");
    expect(r.body).toContain("Delivers · 4 items · no prices");
    expect(r.body).toContain("pizzeria.example ↗");
    expect(r.body).toContain("Demo Grill");
    expect(r.body).toContain("Takeaway · 1 item · prices");
    expect(r.body).toContain("No web page yet");
  });

  it("previews a menu CSV item by item, applies it, and downloads it", async () => {
    const csv = SPEC_MENU.replace("Demo Trattoria,+000", "Demo Pizzeria,+000")
      .replaceAll("Demo Trattoria,,", "Demo Pizzeria,,")
      .replace("item,4,Margherita", "item,1,Margherita");
    const r = await form(w, "menus", "/crew/pizzerias/import", { csv });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("12 Kebab");
    expect(r.body).toContain("new description");
    expect(r.body).toContain("7 Funghi");
    expect(r.body).toContain("Demo Pizzeria · new · € 8.50");
    expect(r.body).toContain("20 Kinkku");
    expect(r.body).toContain("not in the file: hidden, old orders keep it");
    expect(r.body).toContain("Demo Corner Grill · a new pizzeria with 1 items");
    expect(r.body).toContain("Row 7");
    expect(r.body).not.toMatch(/<button[^>]*disabled[^>]*>\s*Apply/);

    const applied = await form(w, "menus", "/crew/pizzerias/import/apply", { csv });
    expect(location(applied)).toBe("/pizza/crew/pizzerias");
    const list = await view(w, "menus", "/crew/pizzerias");
    expect(list.body).toContain("Demo Corner Grill");

    const file = await view(w, "menus", `/crew/pizzerias/menu.csv?pizzeria_id=${pz}`);
    expect(file.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(file.body.split("\n")[0]).toBe(
      "pizzeria,phone,website,service,kind,number,name,description,price",
    );
    expect(file.body).toContain("Demo Pizzeria");
  });

  it("stops at the preview on an error, by row, with Apply off", async () => {
    const r = await form(w, "menus", "/crew/pizzerias/import", {
      csv: "pizzeria,name,price\nDemo Pizzeria,Margherita,abc\n",
    });
    expect(r.body).toContain("Errors: fix these");
    expect(r.body).toContain("Row 2");
    expect(r.body).toMatch(/<button[^>]*disabled[^>]*>\s*Apply/);
  });

  it("edits a pizzeria's phone, web page and service, and hides it", async () => {
    await form(w, "menus", `/crew/pizzerias/${pz}`, {
      do: "save",
      name: "Demo Pizzeria",
      phone: "+000 111",
      website: "https://new.example",
      service: "takeaway",
    });
    const p = json(await w.call("menus", "GET", `/api/pizza/pizzerias/${pz}`));
    expect(p).toMatchObject({
      phone: "+000 111",
      website: "https://new.example",
      service: "takeaway",
    });
    const r = await form(w, "menus", `/crew/pizzerias/${pz}`, { do: "hide" });
    expect(location(r)).toBe("/pizza/crew/pizzerias");
    const listed = (await view(w, "menus", "/crew/pizzerias")).body.split("pizza-hidden-group")[0];
    expect(listed).not.toContain(">Demo Pizzeria<");
  });

  // #1698: a hidden pizzeria has a way back in the pages, as the API has (PATCH hidden: false).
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

  it("is the menu writers'", async () => {
    expect((await view(w, "crew", "/crew/pizzerias")).statusCode).toBe(403);
  });
});

describe.skipIf(!DATABASE_URL)("Food settings", () => {
  it("shows the event's settings, with the legacy defaults", async () => {
    const r = await view(w, "organiser", "/crew/settings");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("Last call before the close");
    expect(r.body).toContain('name="last_call_minutes"');
    expect(r.body).toMatch(/name="release_after_minutes"[^>]*value="120"/);
    expect(r.body).toContain("2 h");
  });

  it("shows the defaults for an event whose food settings nobody has saved yet", async () => {
    for (const unset of [{ version: 0 }, { readStatus: 404 }]) {
      Object.assign(w.adminSettings, { values: {}, version: 0 }, unset);
      const r = await view(w, "organiser", "/crew/settings");
      expect(r.statusCode).toBe(200);
      expect(r.body).toMatch(/name="settings_version" value="0"/);
      expect(r.body).toMatch(/name="release_after_minutes"[^>]*value="120"/);
      expect(r.body).toMatch(/name="ordering_open"[^>]*checked/);
    }
  });

  it("links Integrations beside the AI reader for those with its right, not for the rest of the crew (#1586)", async () => {
    await form(w, "organiser", "/integrations/key", { api_key: "sk-ant-demo-key-0000wxyz" });
    // Beside the reader's fields: the admin menu's own Integrations link is not this one.
    const link =
      /<a[^>]*href="\/pizza\/integrations"[^>]*>\s*Set or replace the key in Integrations\s*<\/a>/;
    expect((await view(w, "organiser", "/crew/settings")).body).toMatch(link);
    for (const who of ["crew", "lead"]) {
      const r = await view(w, who, "/crew/settings");
      expect(r.statusCode).toBe(200);
      expect(r.body).toContain('name="ai_reader"');
      expect(r.body).not.toMatch(link);
    }
  });

  it("says admin is unavailable only when admin fails", async () => {
    w.adminSettings.readStatus = 503;
    expect((await view(w, "organiser", "/crew/settings")).statusCode).toBe(502);
    // A refusal of the person (the right taken since pizza checked it) stays theirs.
    w.adminSettings.readStatus = 403;
    expect((await view(w, "organiser", "/crew/settings")).statusCode).toBe(403);
  });

  it("saves through admin's settings API, keeping what the page does not show", async () => {
    w.adminSettings.values = { settle_to_payer: true, max_open_orders: 3 };
    const r = await form(w, "organiser", "/crew/settings", {
      settings_version: "1",
      ordering_open: "off",
      ordering_note: "  Breakfast orders open at 09:00 ",
      open_by: "crew",
      max_open_orders: "4",
      max_items_per_person: "5",
      last_call_minutes: "15",
      remind_holder_minutes: "45",
      remind_crew_minutes: "90",
      release_after_minutes: "180",
      arrival_check_minutes: "30",
      arrival_check_no_estimate_minutes: "90",
      done_after_arrival_minutes: "120",
      auto_close: "off",
      close_forgotten: "on",
    });
    expect(location(r)).toBe("/pizza/crew/settings");
    // The AI reader's keys are on the page only once an admin has set the provider's key.
    const pageDefaults: Partial<typeof DEFAULT_SETTINGS> = { ...DEFAULT_SETTINGS };
    delete pageDefaults.ai_reader;
    delete pageDefaults.ai_reader_daily_reads;
    delete pageDefaults.ai_reader_monthly_limit_usd;
    expect(w.adminSettings.writes.at(-1)).toEqual({
      host: "demo.test",
      values: {
        ...pageDefaults,
        settle_to_payer: true,
        ordering_open: false,
        ordering_note: "Breakfast orders open at 09:00",
        open_by: "crew",
        max_open_orders: 4,
        last_call_minutes: 15,
        remind_holder_minutes: 45,
        remind_crew_minutes: 90,
        release_after_minutes: 180,
        auto_close: false,
      },
    });
  });

  it("says when someone saved meanwhile", async () => {
    const r = await form(w, "organiser", "/crew/settings", { settings_version: "0" });
    expect(location(r)).toMatch(/^\/pizza\/crew\/settings\?error=Someone/);
    expect(w.adminSettings.writes).toHaveLength(0);
  });

  it("is for whoever may read the event's settings, and saved by whoever may write them", async () => {
    // Nobody outside Food sees them (#746).
    expect((await view(w, "integrator", "/crew/settings")).statusCode).toBe(403);
    for (const who of ["reader", "crew"]) {
      const r = await view(w, who, "/crew/settings");
      expect(r.statusCode).toBe(200);
      expect(r.body).toMatch(/<fieldset[^>]*disabled/);
      expect(r.body).not.toContain("lanstage-savebar");
      expect(r.body).toContain("Only organisers and the Food lead change these.");
      expect(r.body).toContain('href="/pizza/crew/settings"');
      const saved = await form(w, who, "/crew/settings", { settings_version: "1" });
      expect(saved.statusCode).toBe(403);
    }
    expect(w.adminSettings.writes).toHaveLength(0);
  });

  it("lets Food's lead change Food's settings (#746)", async () => {
    const r = await view(w, "lead", "/crew/settings");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("lanstage-savebar");
    expect(r.body).not.toMatch(/<fieldset[^>]*disabled/);
    const saved = await form(w, "lead", "/crew/settings", {
      settings_version: "1",
      max_open_orders: "4",
    });
    expect(location(saved)).toBe("/pizza/crew/settings");
    expect(w.adminSettings.writes.at(-1)?.values.max_open_orders).toBe(4);
  });

  it("draws each field with the shared control and says what it is for (sheet 06)", async () => {
    const r = await view(w, "organiser", "/crew/settings");
    // A switch for on/off, chips for a choice, a stepper with its range and default for counts.
    expect(r.body).toMatch(/<input[^>]*class="lanstage-switch"[^>]*name="ordering_open"/);
    expect(r.body).toMatch(/<label class="lanstage-chip"\s*>\s*<input[^>]*name="open_by"/);
    expect(r.body).toMatch(/class="lanstage-stepper"[\s\S]*?name="max_open_orders"/);
    expect(r.body).toContain("From 1 to 20. Default: 3.");
    // Durations: quick picks inside the bounds, a stepper with its unit; no slider.
    expect(r.body).not.toContain('type="range"');
    expect(r.body).toMatch(
      /data-lanstage-for="pizza-last_call_minutes"[^>]*data-lanstage-pick="10"/,
    );
    expect(r.body).not.toMatch(
      /data-lanstage-for="pizza-last_call_minutes"[^>]*data-lanstage-pick="90"/,
    );
    expect(r.body).toContain("From 1 min to 1 h. Default: 5 min.");
    expect(r.body).toContain("People in an order hear the last call this long before it closes.");
    expect(r.body).toMatch(
      /placeholder="[^"]+"[^>]*name="ordering_note"|name="ordering_note"[^>]*placeholder="[^"]+"/,
    );
  });
});
