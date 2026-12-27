import { describe, expect, it } from "vitest";
import { sayFinnish, withoutCrewMessage } from "./stack/finnish-shots.mjs";
import { FINNISH_VIEWS, finnishName } from "./stack/finnish-views.mjs";
import { attemptOf, chosen, nameOf, planned } from "./stack/screen-views.mjs";
import { SHOW_HANDS, SHOW_VIEWS } from "./stack/handed-show.mjs";

// The screens' Finnish pass (#1606): the handed fixtures' English server texts said in the
// catalog's Finnish, and its views in the run's plan.
describe("a handed state said in Finnish", () => {
  it("says the catalog's texts in Finnish, with their fields, plurals, times and places", () => {
    const state = {
      view: {
        kicker: "Last call",
        qr: { label: "Scan to sign up", hub: "Play" },
        cut_label: "The cut · top 4",
        callout: "Player Nine needs 1 point to take 4th",
        status_text: "Open · closes 18:30 · 12 pizzas",
        rows: ["+ 3 more", "Player Nine"],
        time_text: "23:00",
      },
    };
    expect(sayFinnish(state)).toEqual({
      view: {
        kicker: "Viimeinen tilaisuus",
        qr: { label: "Skannaa ja ilmoittaudu", hub: "Pelaa" },
        cut_label: "Finaaliraja · 4 parasta",
        callout: "Player Nine tarvitsee 1 pisteen 4. sijalle",
        status_text: "Auki · sulkeutuu klo 18.30 · 12 pizzaa",
        rows: ["+ 3 muuta", "Player Nine"],
        time_text: "23.00",
      },
    });
  });

  it("says the most specific text, and a joined text part by part", () => {
    expect(sayFinnish({ lead: "Order closes at", seq: "Order 7" })).toEqual({ lead: "Tilaus sulkeutuu klo", seq: "Tilaus 7" }); // prettier-ignore
    expect(sayFinnish({ label: "Online · 24 h", page: "Now playing" })).toEqual({ label: "Online · 24 h", page: "Pelataan nyt" }); // prettier-ignore
    expect(sayFinnish("Demo Game Cup · Solo heat · 8 racing")).toBe("Demo Game Cup · Yksinpelierä · 8 mukana"); // prettier-ignore
    // A plural with a form for one number ("=3") and only an "other" in English: the final's best of.
    expect(["best of 1", "best of 3", "best of 9"].map(sayFinnish)).toEqual(["yksi erä", "paras kolmesta", "paras 9:stä"]); // prettier-ignore
    // A player's cup standing and the points at stake, as tourney-words.ts says them in Finnish.
    expect(sayFinnish({ team: "3rd · 13 pts", heat: "cup 1st · 1 pt" })).toEqual({ team: "3. · 13 p", heat: "turnauksessa 1. · 1 p" }); // prettier-ignore
    expect(sayFinnish("1st +3 · 2nd +2 · took part +1")).toBe("1. +3 · 2. +2 · osallistuminen +1");
    expect(sayFinnish({ place: "1st", line: "2nd Nova", points: "+3 cup points" })).toEqual({ place: "1.", line: "2. Nova", points: "+3 turnauspistettä" }); // prettier-ignore
  });

  it("says the demo event's own words as the Finnish event does", () => {
    expect(sayFinnish({ name: "Lobby", body: "Order 7 · Collect at the café" })).toEqual({ name: "Aula", body: "Tilaus 7 · Noutopiste: Kahvila" }); // prettier-ignore
  });

  // A bracket match's name is Screen's own (tourney-words.ts, matchName), not the demo event's.
  it("says a bracket match's round and number from Screen's catalog", () => {
    expect(["Round 2 · Match 3", "Upper semi-final", "Grand final"].map(sayFinnish)).toEqual(["Kierros 2 · Ottelu 3", "Yläkaavion välierä", "Suurfinaali"]); // prettier-ignore
  });

  it("leaves the layout as it is: its aspect is no time", () => {
    const state = { layout: { aspect: "9:16", name: "Order 7" }, time_text: "20:30" };
    expect(sayFinnish(state)).toEqual({ layout: { aspect: "9:16", name: "Order 7" }, time_text: "20.30" }); // prettier-ignore
  });

  it("leaves an organiser's or player's text as it is", () => {
    expect(sayFinnish({ title: "Demo Game Cup", n: 3, on: true, none: null })).toEqual({
      title: "Demo Game Cup",
      n: 3,
      on: true,
      none: null,
    });
  });
});

describe("Ambient's Finnish twin", () => {
  it("draws without the crew message the Finnish event posts, as its English one", () => {
    const card = { widget: "announcement", view: { title: "Palkintoarvonta lavalla" } };
    const agenda = { widget: "agenda_now", view: {} };
    const message = { override_id: "ann_1", role: "rail", template: "announcement", content: {} };
    const line = { widget: "ticker", view: { items: ["Palkintoarvonta lavalla"] } };
    const state = {
      regions: [
        { id: "r1", role: "rail", claim: message, widgets: [card, agenda], order: [1, 0] },
        { id: "r2", role: "hero", claim: null, widgets: [agenda] },
        { id: "r3", role: "ticker", claim: null, widgets: [line] },
      ],
    };
    expect(withoutCrewMessage(state)).toEqual({
      regions: [
        { id: "r1", role: "rail", claim: null, widgets: [agenda], order: [0] },
        { id: "r2", role: "hero", claim: null, widgets: [agenda] },
        { id: "r3", role: "ticker", claim: null, widgets: [line] },
      ],
    });
  });
});

describe("the Finnish views in the run's plan", () => {
  const names = FINNISH_VIEWS.map(([theme, view, size]) => finnishName(nameOf(theme, view, size)));

  it("names each view as its English one with -fi before the size", () => {
    expect(finnishName("theming-default-screen-pulse-1920x1080")).toBe(
      "theming-default-screen-pulse-fi-1920x1080",
    );
  });

  it("plans every Finnish view, the Pulse's frames over it in the Pulse's attempt", () => {
    const all = planned();
    for (const name of names) expect(all).toContain(name);
    expect(all).toContain("theming-synthwave-screen-identify-fi-1920x1080");
    expect(attemptOf("theming-synthwave-screen-identify-fi-1920x1080")).toBe(
      "theming-synthwave-screen-pulse-fi-1920x1080",
    );
  });

  it("takes them in any run of the default theme, the upright one in the book", () => {
    const upright = (n: string) => n.endsWith("-1080x1920");
    const run = chosen({ themes: ["default"] });
    for (const name of names) expect(run.includes(name), name).toBe(!upright(name));
    const book = chosen({ themes: ["default"], book: true });
    for (const name of names) expect(book).toContain(name);
    expect(chosen({ themes: ["arcade"] }).some((n) => n.includes("-fi-"))).toBe(false);
  });

  it("covers the issue's views: four layouts in two themes, the tournament, food, an announcement, pairing, upright", () => {
    const layouts = ["pulse", "dashboard", "hero", "ambient"];
    for (const theme of ["default", "synthwave"])
      for (const view of layouts)
        expect(FINNISH_VIEWS.some(([t, v]) => t === theme && v === view)).toBe(true);
    expect(FINNISH_VIEWS.some(([, , [w, h]]) => h > w)).toBe(true);
    expect(FINNISH_VIEWS.some(([, v]) => v === "pairing")).toBe(true);
    // The evening's stories, every one of the six (#1648).
    const shows = FINNISH_VIEWS.filter(([, v]) => SHOW_VIEWS.includes(v)).map(([, v]) => v);
    expect(new Set(shows.flatMap((v) => SHOW_HANDS[v] ?? []))).toEqual(new Set(["player_spotlight", "stat_highlight", "rivalry", "climber", "session_recap", "best_moments"])); // prettier-ignore
  });
});
