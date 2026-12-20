// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES, templateFor } from "../src/templates.js";
import { renderTree } from "../src/tree.js";
import type { TreeNode } from "../src/tree.js";

const draw = (nodes: readonly TreeNode[], view: Record<string, unknown>): HTMLElement => {
  const box = document.createElement("div");
  box.append(...renderTree(nodes, { qr: null, stale: false, empty: false, ...view }));
  return box;
};

// contracts/screen.md, Widgets, and the claim-only templates; `logo` is theming's.
const TYPES = [
  "clock", "agenda_now", "countdown", "hot_game", "now_playing", "bracket", "leaderboard", "photo",
  "announcement", "ticker", "food_status", "qr", "checkin_qr", "venue_info", "stats",
  "match_called", "winner_card", "sting", "logo", "voice_rooms", "activity_graph",
]; // prettier-ignore

describe("the player's default templates", () => {
  it("has one for every widget and claim template the screen draws", () => {
    for (const type of TYPES) expect(DEFAULT_TEMPLATES[type], type).toBeInstanceOf(Array);
  });

  it("draws each widget's view-model fields", () => {
    const t = (type: string, view: Record<string, unknown>) =>
      draw(DEFAULT_TEMPLATES[type] ?? [], view).textContent;
    expect(t("clock", { time: "18:42", date: "Sat 14 Mar" })).toBe("Sat 14 Mar18:42");
    const items = [
      { name: "Dinner", state: "now", starts_text: "18:00", ends_text: "19:15", location: "Café", delay_minutes: 15 },
      { name: "Semis", state: "next", starts_text: "19:30", ends_text: null, location: null, delay_minutes: 0 },
    ]; // prettier-ignore
    const agenda = t("agenda_now", { title: "Now and next", items });
    expect(agenda).toContain("Dinner");
    expect(agenda).toContain("+15 min");
    expect(agenda).toContain("Semis");
    expect(t("ticker", { text: "Seats open 20:30." })).toBe("InfoSeats open 20:30.");
    expect(
      t("venue_info", { wifi: [{ ssid: "demo-guest", password: null, note: null }] }),
    ).toContain("demo-guest");
    expect(t("announcement", { title: "Dinner is served", body: "Café", level: "info" })).toContain(
      "Dinner is served",
    );
  });

  // contracts/screen.md, Widgets: an announcement's edit and its ticker line (#115, L4, L13).
  it("marks an edited announcement Updated, and carries its ticker line for the ticker role", () => {
    const view = { title: "Pizza is here", body: "At the desk", level: "info" };
    const plain = draw(DEFAULT_TEMPLATES.announcement ?? [], view);
    expect(plain.querySelector(".lanstage-widget__updated")).toBeNull();
    expect(plain.querySelector(".lanstage-widget__ticker-line")).toBeNull();
    const edited = draw(DEFAULT_TEMPLATES.announcement ?? [], {
      ...view,
      updated: true,
      ticker_line: "Pizza is here · At the desk",
    });
    expect(edited.querySelector(".lanstage-widget__updated")?.textContent).toBe("Updated");
    expect(edited.querySelector(".lanstage-widget__ticker-line")?.textContent).toBe(
      "Pizza is here · At the desk",
    );
  });

  it("labels an announcement's ticker line Urgent or Updated instead of Info", () => {
    const t = (view: Record<string, unknown>) =>
      draw(DEFAULT_TEMPLATES.ticker ?? [], { text: "Semis in 15 min", ...view }).querySelector(
        ".lanstage-widget__label",
      )?.textContent;
    expect(t({})).toBe("Info");
    expect(t({ urgent: true, source: "moments" })).toBe("Urgent");
    expect(t({ urgent: true, updated: true, source: "moments" })).toBe("Updated");
  });

  // #638 (V5): the look gives an urgent line's label the warning colour, as the card's.
  it("marks an urgent ticker line's label for the look", () => {
    const label = (view: Record<string, unknown>) =>
      draw(DEFAULT_TEMPLATES.ticker ?? [], { text: "Semis in 15 min", ...view }).querySelector(
        ".lanstage-widget__label",
      );
    expect(label({ urgent: true })?.querySelector(".lanstage-widget__urgent")?.textContent).toBe(
      "Urgent",
    );
    expect(label({})?.querySelector(".lanstage-widget__urgent")).toBeNull();
    expect(
      label({ urgent: true, updated: true })?.querySelector(".lanstage-widget__urgent"),
    ).toBeNull();
  });

  it("draws the Wi-Fi name and its password each as a part the look keeps on one line (#546)", () => {
    const view = { wifi: { ssid: "demo-guest", password: "lan-party-2026", note: null } };
    const box = draw(DEFAULT_TEMPLATES.venue_info ?? [], view);
    expect(box.querySelector(".lanstage-widget__name")?.textContent).toBe("demo-guest");
    const password = box.querySelector(".lanstage-widget__password");
    expect(password?.textContent).toBe("lan-party-2026");
    expect(password?.classList.contains("lanstage-widget__meta")).toBe(true);
  });

  // contracts/screen.md, Widgets: the food box lists every order (#643, D2) and leads with the
  // first order's time, large (#771); Moments' content without `orders` (Screen has not the order)
  // draws the pizzeria alone, never the API's state name.
  it("lists each order in the food box after its lead, and never shows a raw state", () => {
    const orders = [
      { pizzeria_name: "Demo Pizzeria", status_text: "Open · closes 18:30 · 9 pizzas" },
      { pizzeria_name: "Demo Trattoria", status_text: "On the way · about 19:31" },
    ];
    const box = draw(DEFAULT_TEMPLATES.food_status ?? [], {
      title: "Food",
      state: "open",
      pizzeria_name: "Demo Pizzeria",
      big_label: "Order closes at",
      big_text: "18:30",
      orders,
    });
    expect(box.querySelector(".lanstage-widget__title")?.textContent).toBe("Food");
    const lead = box.querySelector(".lanstage-widget__lead");
    expect(lead?.querySelector(".lanstage-widget__label")?.textContent).toBe("Order closes at");
    expect(lead?.querySelector(".lanstage-widget__big")?.textContent).toBe("18:30");
    // The rows follow the lead; the look hides a row's status where its detail or the lead says
    // it (food.css).
    expect(lead?.nextElementSibling?.className).toBe("lanstage-widget__row");
    const rows = [...box.querySelectorAll(".lanstage-widget__row")].map((r) => r.textContent);
    expect(rows).toEqual([
      "Demo PizzeriaOpen · closes 18:30 · 9 pizzas",
      "Demo TrattoriaOn the way · about 19:31",
    ]);
    const quiet = draw(DEFAULT_TEMPLATES.food_status ?? [], {
      title: "Food",
      big_label: null,
      big_text: null,
      orders,
    });
    expect(quiet.querySelector(".lanstage-widget__lead")).toBeNull();
    const claim = draw(DEFAULT_TEMPLATES.food_status ?? [], {
      state: "placed",
      pizzeria_name: "Demo Pizzeria",
      target_at: "2026-01-01T18:30:00Z",
    });
    expect(claim.querySelector(".lanstage-widget__headline")?.textContent).toBe("Demo Pizzeria");
    expect(claim.textContent).not.toContain("placed");
    expect(claim.querySelector("time")).toBeNull();
    expect(claim.querySelectorAll(".lanstage-widget__row")).toHaveLength(0);
    expect(claim.querySelector(".lanstage-widget__kicker")).toBeNull();
  });

  // contracts/screen.md, Trend arrows (#416): the direction in the class, no arrow without one.
  it("draws a trend arrow beside each statistic that has one", () => {
    const stats = draw(DEFAULT_TEMPLATES.stats ?? [], {
      members: 1240,
      online: 218,
      in_voice: 38,
      online_trend: "up",
      in_voice_trend: "down",
    });
    const trends = [
      ...stats.querySelectorAll(".lanstage-widget__stats .lanstage-widget__trend"),
    ].map((e) => e.className);
    expect(trends).toEqual([
      "lanstage-widget__trend lanstage-widget__trend--up",
      "lanstage-widget__trend lanstage-widget__trend--down",
    ]);
    expect(stats.querySelector(".lanstage-widget__big")?.textContent).toBe("218");
    const playing = draw(DEFAULT_TEMPLATES.now_playing ?? [], {
      available: true,
      games: [
        { game_id: "g_1", name: "Demo Game", players: 41, trend: "flat" },
        { game_id: "g_2", name: "Demo Racer", players: 23 },
      ],
    });
    const rows = [...playing.querySelectorAll(".lanstage-widget__row")];
    expect(rows.map((r) => r.querySelector(".lanstage-widget__trend")?.className ?? null)).toEqual([
      "lanstage-widget__trend lanstage-widget__trend--flat",
      null,
    ]);
    // The games not listed and the activities that match no game: counted, never named.
    const others = draw(DEFAULT_TEMPLATES.now_playing ?? [], {
      available: true,
      games: [{ game_id: "g_1", name: "Demo Game", players: 41 }],
      others: { players: 11 },
    });
    const last = [...others.querySelectorAll(".lanstage-widget__row")].at(-1);
    expect(last?.className).toBe("lanstage-widget__row lanstage-widget__row--others");
    expect(last?.textContent).toBe("Other games11");
    expect(draw(DEFAULT_TEMPLATES.now_playing ?? [], { games: [] }).querySelector(".lanstage-widget__row--others")).toBeNull(); // prettier-ignore
    // The busy voice rooms, each by name with its count (mockup 12).
    const voice = draw(DEFAULT_TEMPLATES.voice_rooms ?? [], {
      rooms: [
        { name: "Lobby", member_count: 14 },
        { name: "Match 3 · Team A", member_count: 5 },
      ],
    });
    expect(voice.querySelector(".lanstage-widget__title")?.textContent).toBe("Voice rooms");
    expect([...voice.querySelectorAll(".lanstage-widget__row")].map((r) => r.textContent)).toEqual([
      "Lobby14",
      "Match 3 · Team A5",
    ]);
    // A value that is not a direction never adds a class of its own.
    const odd = draw(DEFAULT_TEMPLATES.stats ?? [], { online: 1, online_trend: "up x" });
    expect(odd.querySelector(".lanstage-widget__trend")?.className).toBe(
      "lanstage-widget__trend lanstage-widget__trend--upx",
    );
  });

  // #918: one peak on the Dashboard, in Right now; the graph shows its scale.
  it("draws the activity graph with its scale and no peak of its own", () => {
    const graph = draw(DEFAULT_TEMPLATES.activity_graph ?? [], {
      label: "Online · 24 h",
      peak: { count: 14, at: "2026-11-30T12:39:00Z", time_text: "14:39" },
      scale: [{ value: 15 }, { value: 10 }, { value: 5 }, { value: 0 }],
      points: [{ time_text: "14:00", value: 14, level: 9, tick_text: "14:00" }],
    });
    expect(graph.querySelector(".lanstage-widget__title")?.textContent).toBe("Online · 24 h");
    expect(graph.textContent).not.toContain("peak");
    expect(graph.querySelectorAll(".lanstage-widget__gridline")).toHaveLength(4);
  });

  // #918: Playing now's title stands first, and a box drawn with nobody playing says so.
  it("says nobody is playing when Playing now has no game to list", () => {
    const empty = draw(DEFAULT_TEMPLATES.now_playing ?? [], { empty: true });
    expect(empty.querySelector(".lanstage-widget__title")?.textContent).toBe("Playing now");
    expect(empty.querySelector(".lanstage-widget__empty")?.textContent).toBe(
      "Nobody is playing right now",
    );
    const others = draw(DEFAULT_TEMPLATES.now_playing ?? [], { games: [], others: { players: 6 } }); // prettier-ignore
    expect(others.querySelector(".lanstage-widget__empty")).toBeNull();
    const one = draw(DEFAULT_TEMPLATES.now_playing ?? [], { games: [{ name: "Demo Game", players: 3 }] }); // prettier-ignore
    expect(one.querySelector(".lanstage-widget__empty")).toBeNull();
  });

  // Sheet 10, Right now: online, in voice and checked in, each peak under its number.
  it("draws Right now with the day's peaks, and only the numbers it has", () => {
    const full = draw(DEFAULT_TEMPLATES.stats ?? [], {
      members: 400,
      online: 218,
      in_voice: 38,
      checked_in: 164,
      online_peak: { count: 231, at: "2026-11-20T23:30:00Z", time_text: "01:30" },
      in_voice_peak: { count: 64, at: "2026-11-20T21:00:00Z", time_text: "23:00" },
    });
    const stats = [...full.querySelectorAll(".lanstage-widget__stat")].map((s) => s.textContent);
    expect(stats).toEqual([
      "218onlinepeak 231 · 01:30",
      "38in voicepeak 64 · 23:00",
      "164checked in",
    ]);
    expect(full.querySelector(".lanstage-widget__still")?.textContent).toBe("218 still online");
    // Before the bot counts, only the check-ins: no empty labels, and no line for Ambient.
    const arrivals = draw(DEFAULT_TEMPLATES.stats ?? [], { checked_in: 0 });
    expect(
      [...arrivals.querySelectorAll(".lanstage-widget__stat")].map((s) => s.textContent),
    ).toEqual(["0checked in"]);
    expect(arrivals.querySelector(".lanstage-widget__still")).toBeNull();
  });

  // Change 6: the wall of five tiles, the lead first with its caption, and the pop over it.
  it("draws the photo wall, and the pop only while the photo is featured", () => {
    const tile = (id: string) => ({ url: `/f/${id}.jpg`, caption: id, author_name: null });
    const view = { ...tile("a"), featured: false, tiles: ["a", "b", "c", "d", "e"].map(tile) };
    const wall = draw(DEFAULT_TEMPLATES.photo ?? [], view);
    const srcs = [...wall.querySelectorAll(".lanstage-widget__tile img")].map((i) =>
      i.getAttribute("src"),
    );
    expect(srcs).toEqual(["/f/a.jpg", "/f/b.jpg", "/f/c.jpg", "/f/d.jpg", "/f/e.jpg"]);
    expect(wall.querySelector(".lanstage-widget__pop")).toBeNull();
    const pop = draw(DEFAULT_TEMPLATES.photo ?? [], {
      ...view,
      featured: true,
      author_name: "Sam",
    });
    expect(pop.querySelector(".lanstage-widget__pop img")?.getAttribute("src")).toBe("/f/a.jpg");
    // The pop is the frame's print (#1184, r5-05): the caption, then who sent it.
    expect(pop.querySelector(".lanstage-widget__pop figcaption")?.textContent).toBe("a");
    expect(pop.querySelector(".lanstage-widget__pop .lanstage-widget__pop-by")?.textContent).toBe("sent by Sam"); // prettier-ignore
  });

  it("puts the countdown's target in a <time> the player keeps counting", () => {
    const box = draw(DEFAULT_TEMPLATES.countdown ?? [], {
      label: "Semis start in",
      target_at: "2026-01-01T19:30:00Z",
      ends_text: null,
    });
    expect(box.textContent).toContain("Semis start in");
    expect(box.querySelector("time.lanstage-widget__big")?.getAttribute("datetime")).toBe(
      "2026-01-01T19:30:00Z",
    );
  });

  it("draws the QR handoff of a widget, and a QR widget's own code", () => {
    const qr = {
      url: "https://a.test/notify/",
      label: "Schedule",
      image_url: "data:image/svg+xml;base64,QQ",
    };
    const rail = draw(DEFAULT_TEMPLATES.agenda_now ?? [], { title: "Now", items: [], qr });
    expect(rail.querySelector("img")?.getAttribute("src")).toBe(qr.image_url);
    const own = draw(DEFAULT_TEMPLATES.qr ?? [], { ...qr, qr: null });
    expect(own.querySelector("img")?.getAttribute("src")).toBe(qr.image_url);
    expect(own.textContent).toContain("Schedule");
  });

  it("draws the logo, or the event's name without one", () => {
    const logo = draw(DEFAULT_TEMPLATES.logo ?? [], {
      url: "/theming/a/l.svg",
      name: "Demo Event",
    });
    expect(logo.querySelector("img")?.getAttribute("src")).toBe("/theming/a/l.svg");
    expect(logo.textContent).toBe("Demo Event");
    expect(draw(DEFAULT_TEMPLATES.logo ?? [], { url: null, name: "Demo Event" }).textContent).toBe(
      "Demo Event",
    );
  });
});

describe("which template a widget draws with", () => {
  const theirs = [
    { name: "big_clock", widget: "clock", tree: [{ text: "big" }] },
    { name: "clock", widget: "clock", tree: [{ text: "theirs" }] },
    { name: "countdown", widget: "agenda_now", tree: [{ text: "wrong type" }] },
  ];

  it("takes the entry's template, then the theme's template named as the type, then the default", () => {
    expect(templateFor("clock", "big_clock", theirs)).toEqual([{ text: "big" }]);
    expect(templateFor("clock", null, theirs)).toEqual([{ text: "theirs" }]);
    expect(templateFor("clock", "missing", theirs)).toEqual([{ text: "theirs" }]);
    expect(templateFor("countdown", null, theirs)).toBe(DEFAULT_TEMPLATES.countdown);
    expect(templateFor("countdown", "countdown", theirs)).toBe(DEFAULT_TEMPLATES.countdown);
  });

  it("has nothing for a type it does not know", () => {
    expect(templateFor("sponsor", null, [])).toEqual([]);
    expect(templateFor("clock", null, "junk")).toBe(DEFAULT_TEMPLATES.clock);
  });
});
