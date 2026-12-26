// @vitest-environment happy-dom
// The words the player writes itself, beside its templates', in the event's language (#1606).
import { afterEach, describe, expect, it } from "vitest";
import { postedText } from "../src/announce-motion.js";
import { announceView } from "../src/announce-template.js";
import { posterView } from "../src/announce-poster.js";
import { moreGames, moreOnDay, moreRows, otherGames, playingCount } from "../src/fold-words.js";
import { withPlayers } from "../src/playing-people.js";
import { fillCountdowns, liveView } from "../src/widget.js";
import { setLanguage } from "../src/words.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const at = (ms: number): string => new Date(T0 + ms).toISOString();

describe("the player's own words in Finnish (#1606)", () => {
  afterEach(() => setLanguage("en"));

  it("says when an announcement was posted", () => {
    setLanguage("fi");
    expect(postedText(10_000)).toBe("Julkaistu äsken");
    expect(postedText(3 * 60_000)).toBe("Julkaistu 3 min sitten");
    expect(postedText(65 * 60_000)).toBe("Julkaistu 1 h 5 min sitten");
    const level = (value: string) => announceView({ title: "x", level: value }).level_label;
    expect(["info", "important", "urgent", "emergency"].map(level)).toEqual(["Tiedote", "Tärkeä", "Kiireellinen", "Hätätilanne"]); // prettier-ignore
  });

  it("says the clock, a hot game's surge and an arrived order's age", () => {
    setLanguage("fi");
    const clock = liveView("clock", {}, T0 + 30 * 60_000, "UTC");
    expect(clock.time).toBe("18.30");
    expect(clock.date).toBe("la 14.3.");
    expect(liveView("hot_game", { since: at(-20 * 60_000) }, T0, "UTC")).toMatchObject({
      since_text: "17.40",
      since_line: "Nousussa klo 17.40 alkaen",
    });
    const food = (ms: number) =>
      (liveView("food_status", { arrived: { at: at(0) } }, T0 + ms, "UTC").arrived as Record<string, unknown>).ago_text; // prettier-ignore
    expect(food(10_000)).toBe("äsken");
    expect(food(6 * 60_000)).toBe("6 min sitten");
  });

  it("counts the chips and the run of show's next item in words", () => {
    setLanguage("fi");
    const root = document.createElement("div");
    root.innerHTML =
      `<p class="lanstage-widget__chip">Cup <time class="lanstage-widget__chip-time" datetime="${at(12 * 60_000)}"></time></p>` +
      `<p><time class="lanstage-widget__in" datetime="${at(65 * 60_000)}"></time></p>`; // prettier-ignore
    fillCountdowns(root, T0);
    expect(root.querySelector(".lanstage-widget__chip-time")?.textContent).toBe("12 min päästä");
    expect(root.querySelector(".lanstage-widget__in")?.textContent).toBe("1 h 5 min päästä");
  });

  it("counts who plays and what a food poster holds", () => {
    setLanguage("fi");
    const one = withPlayers({ games: [{ name: "Shakki", players: 1 }] });
    expect(one.total_text).toBe("1 peli · 1 pelaaja");
    expect(one.playing_text).toBe("1 pelaa");
    const many = withPlayers({
      games: [
        { name: "A", players: 2 },
        { name: "B", players: 3 },
      ],
    });
    expect(many.total_text).toBe("2 peliä · 5 pelaajaa");
    const poster = posterView({ art_kind: "food", names: [], pizza_count: 2, people_count: 3, holder_name: "Juno" }); // prettier-ignore
    expect(poster).toEqual({
      counts: "2 pizzaa 3 hengelle",
      by: " · tilasi Juno",
      pickup: "noutopiste",
      in_order: "Tässä tilauksessa · 3",
    });
  });

  it("names the rows a full list folds away", () => {
    expect([moreRows(4), moreOnDay(moreRows(4), "Saturday"), otherGames(), moreGames(3), playingCount("12")]) // prettier-ignore
      .toEqual(["+4 more", "+4 more on Saturday", "Other games", "+3 more games", "12 playing"]);
    setLanguage("fi");
    expect([moreRows(1), moreRows(4), moreOnDay(moreRows(4), "lauantai"), otherGames(), moreGames(1), moreGames(3), playingCount("12")]) // prettier-ignore
      .toEqual(["+1 muu", "+4 muuta", "+4 muuta: lauantai", "Muut pelit", "+1 muu peli", "+3 muuta peliä", "12 pelaa"]); // prettier-ignore
  });
});
