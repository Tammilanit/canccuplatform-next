/**
 * The hall's screens in the event's language (#1606): the food box, the header's chips, the
 * coming hours and the agenda's boxes say the platform's words in Finnish, with Finnish times,
 * while the organisers' own words (a pizzeria, an item's title) stay as written.
 */
import { describe, expect, it } from "vitest";
import { clock } from "@lanstage/kit/i18n";
import { foodFields } from "../src/compose/food.js";
import { foodView } from "../src/compose/food-view.js";
import type { FoodOrder } from "../src/compose/food.js";
import { headerChips } from "../src/compose/chips.js";
import { timelineFields } from "../src/compose/timeline.js";
import { textOf, viewOf } from "../src/compose/widgets.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { timeText, words } from "../src/compose/words.js";

const NOW = Date.parse("2026-12-11T19:00:00Z");
const at = (min: number): string => new Date(NOW + min * 60_000).toISOString();
const fi = words("fi");

const order = (over: Partial<FoodOrder> = {}): FoodOrder => ({
  id: "po_1",
  seq: 1,
  state: "open",
  pizzeria_name: "Demo Pizzeria",
  target_at: null,
  closes_at: at(30),
  estimate_at: null,
  pickup: null,
  holder_name: "Juno",
  pizza_count: 9,
  people_count: 6,
  placed_at: null,
  arrived_at: null,
  ...over,
});

const item = (over: Partial<AgendaItem> = {}): AgendaItem => ({
  id: "a1",
  title: "Demo Game Cup",
  kind: "tournament",
  starts_at: at(60),
  ends_at: at(120),
  delay_minutes: 0,
  location: null,
  visibility: "public",
  ...over,
});

const facts = (over: Partial<ZoneFacts> = {}): ZoneFacts => ({
  now: new Date(NOW),
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  lang: "fi",
  logoUrl: null,
  agenda: { current: [], next: [item()] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  ...over,
});

const time = (iso: string | null) => (iso === null ? null : timeText(new Date(iso), "Europe/Helsinki", "fi")); // prettier-ignore

describe("Finnish times", () => {
  it("say a time as the kit's clock does, with a dot", () => {
    const d = new Date(at(30));
    expect(timeText(d, "Europe/Helsinki", "fi")).toBe(clock(d, "Europe/Helsinki", "fi"));
    expect(timeText(d, "Europe/Helsinki")).toBe(clock(d, "Europe/Helsinki", "en"));
    expect(textOf(at(30), facts())).toBe("21.30");
    expect(textOf(at(30), facts({ lang: "en" }))).toBe("21:30");
  });
});

describe("the food box in Finnish", () => {
  it("says each order's state, its lead and its counts", () => {
    const view = foodFields([order(), order({ id: "po_2", seq: 2, state: "closed" })], { nowMs: NOW, time, names: true, say: fi }); // prettier-ignore
    expect(view).toMatchObject({ title: "Ruoka", big_label: "Tilaus sulkeutuu klo", big_text: "21.30", countdown_label: "Sulkeutumiseen" }); // prettier-ignore
    const rows = view?.orders as { status_text: string; detail_text: string | null }[];
    expect(rows[0]).toMatchObject({ status_text: "Auki · sulkeutuu klo 21.30 · 9 pizzaa", detail_text: "9 pizzaa" }); // prettier-ignore
    expect(rows[1]?.status_text).toBe("Suljettu · tilataan");
  });

  it("says an order on the way and one that is here", () => {
    const status = (o: Partial<FoodOrder>) =>
      (foodFields([order(o)], { nowMs: NOW, time, names: true, say: fi })?.orders as { status_text: string }[])[0]?.status_text; // prettier-ignore
    expect(status({ state: "placed", estimate_at: at(40) })).toBe("Matkalla · noin klo 21.40");
    expect(status({ state: "placed", estimate_at: at(-5) })).toBe("Matkalla · myöhässä");
    expect(status({ state: "placed" })).toBe("Matkalla");
    expect(status({ state: "arrived", arrived_at: at(-1), pickup: "Info" })).toBe("Pizza on täällä · nouto: Info"); // prettier-ignore
    expect(status({ state: "arrived", arrived_at: at(-1) })).toBe("Pizza on täällä · Juno jakaa");
    const lead = foodFields([order({ state: "placed", estimate_at: at(40) })], { nowMs: NOW, time, names: true, say: fi }); // prettier-ignore
    expect(lead).toMatchObject({ big_label: "Perillä noin klo", countdown_label: "Saapumiseen" });
  });

  it("joins the order and says the arrived card in Finnish", () => {
    expect(foodView([order()], facts(), true)?.join).toMatchObject({ label: "Mukaan tilaukseen" });
    const here = order({ state: "arrived", arrived_at: at(-6), pickup: "Info", pizza_count: 1, people_count: 1 }); // prettier-ignore
    expect(foodView([here], facts(), true)?.arrived).toMatchObject({
      order_text: "Tilaus 1",
      counts_text: "1 pizza · 1 henkilö",
      arrived_text: "saapui klo 20.54",
    });
  });
});

describe("the header's chips in Finnish", () => {
  it("say the order and its time, quiet hours by their own title", () => {
    const chips = headerChips({
      orders: [order({ closes_at: at(20) })],
      items: [item({ kind: "quiet_hours", title: "Hiljaisuus", starts_at: at(10) })],
      nowMs: NOW,
      zoneKey: "main",
      time,
      say: fi,
    });
    expect(chips.map((c) => [c.label, c.text, c.time])).toEqual([
      ["Hiljaista", "Hiljaisuus", "klo 21.10 alkaen"],
      ["Ruoka", "Pizzatilaus 1", "sulkeutuu klo 21.20"],
    ]);
    const states = (o: Partial<FoodOrder>) =>
      headerChips({ orders: [order(o)], items: [], nowMs: NOW, zoneKey: "main", time, say: fi })[0]?.time; // prettier-ignore
    expect(states({ state: "closed" })).toBe("tilataan");
    expect(states({ state: "placed", estimate_at: at(20) })).toBe("perillä ≈ 21.20");
    expect(states({ state: "placed", estimate_at: at(-1) })).toBe("matkalla");
    expect(states({ state: "arrived", arrived_at: at(-1) })).toBe("täällä nyt");
  });
});

describe("the coming hours in Finnish", () => {
  it("say the box's title, its window and the pizza order's mark", () => {
    const line = timelineFields([item()], {
      nowMs: NOW,
      timeZone: "Europe/Helsinki",
      zoneKey: "main",
      unitsWide: 177,
      orders: [order({ closes_at: at(30) })],
      time,
      say: fi,
    });
    expect(line).toMatchObject({ title: "Ajo-ohjelma" });
    expect(String(line?.subtitle)).toMatch(/^(Seuraavat \d+ tuntia|Tänään keskiyöhön asti)$/);
    expect((line?.marks as { label: string }[])[0]?.label).toBe("Pizzatilaus sulkeutuu");
  });
});

describe("the agenda's boxes in Finnish", () => {
  it("say the box's heading, the clock and the check-in QR's label", () => {
    const now = viewOf("agenda_now", {}, facts());
    expect(now).toMatchObject({ title: "Nyt ja seuraavaksi", heading: "Tulossa" });
    expect((now.items as { starts_text: string }[])[0]?.starts_text).toBe("22.00");
    const c = viewOf("clock", {}, facts());
    expect(c).toMatchObject({ time: "21.00", date: "pe 11.12." });
    expect(viewOf("clock", {}, facts({ lang: "en" }))).toMatchObject({ time: "21:00", date: "Fri 11 Dec" }); // prettier-ignore
    const code = {
      purpose: "arrival",
      code: "x",
      url: "/c/x",
      valid_until: at(5),
      rotates_at: at(5),
    };
    expect(viewOf("checkin_qr", {}, facts({ checkin: code }))).toMatchObject({ label: "Ilmoittaudu paikalle" }); // prettier-ignore
    expect(viewOf("agenda_now", { qr: "auto" }, facts()).qr).toMatchObject({ label: "Ohjelma" });
  });

  it("say each row's state, the label the rows draw above their names", () => {
    const agenda = {
      current: [item({ id: "a0", starts_at: at(-30) })],
      next: [item({ id: "a1", delay_minutes: 15 }), item({ id: "a2", starts_at: at(90) })],
      later: [item({ id: "a3", starts_at: at(180) })],
    };
    type Row = { state: string; state_text: string };
    const view = viewOf("agenda_now", {}, facts({ agenda }));
    const said = (rows: unknown) => (rows as Row[]).map((r) => [r.state, r.state_text]);
    expect(said(view.items)).toEqual([["now", "Nyt"], ["delayed", "Myöhässä"], ["next", "Seuraavaksi"]]); // prettier-ignore
    expect(said(view.later)).toEqual([["next", "Seuraavaksi"]]);
    const en = viewOf("agenda_now", {}, facts({ agenda, lang: "en" }));
    expect(said(en.items)).toEqual([
      ["now", "Now"],
      ["delayed", "Delayed"],
      ["next", "Next"],
    ]);
  });
});
