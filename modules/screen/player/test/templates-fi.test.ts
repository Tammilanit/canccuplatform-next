// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import EN from "../../src/i18n/en.json" with { type: "json" };
import { POSTER } from "../src/announce-poster.js";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";
import type { TreeNode } from "../src/tree.js";
import { setLanguage } from "../src/words.js";

// The player's own words in the event's language (#1606): every word a default template draws is
// a catalog text (`{{say.<key>}}`); what is left as a plain text node is the same in every language.
const NEUTRAL = /^(?:[\s\d+·:.,!–()\-/]|min|h|s|vs|cup|Wi-Fi)*$/;

type Found = { texts: string[]; words: string[] };

function walk(nodes: readonly TreeNode[], into: Found): Found {
  for (const node of nodes) {
    if ("text" in node) into.texts.push(node.text);
    else if ("field" in node) {
      if (node.field.startsWith("say.")) into.words.push(node.field.slice(4));
    } else if ("section" in node) walk(node.children, into);
    else if ("element" in node) {
      for (const [name, value] of Object.entries(node.attrs))
        if (name !== "class" && name !== "aria-hidden") walk(value, into);
      walk(node.children, into);
    }
  }
  return into;
}

const ALL = [...Object.values(DEFAULT_TEMPLATES), POSTER];

describe("the default templates' words (#1606)", () => {
  it("draw no word of their own: each is a catalog text", () => {
    const found: Found = { texts: [], words: [] };
    for (const tree of ALL) walk(tree, found);
    expect([...new Set(found.texts.filter((text) => !NEUTRAL.test(text)))]).toEqual([]);
  });

  it("read only texts the catalog has", () => {
    const found: Found = { texts: [], words: [] };
    for (const tree of ALL) walk(tree, found);
    expect(found.words.length).toBeGreaterThan(50);
    expect(found.words.filter((key) => !(key in EN))).toEqual([]);
  });
});

const draw = (type: string, view: Record<string, unknown>): string => {
  const box = document.createElement("div");
  box.append(...renderTree(DEFAULT_TEMPLATES[type] ?? [], { qr: null, stale: false, ...view }));
  return box.textContent.replace(/\s+/g, " ");
};

describe("the default templates in Finnish (#1606)", () => {
  afterEach(() => setLanguage("en"));

  it("say the run of show, the countdown and the numbers in Finnish", () => {
    setLanguage("fi");
    const items = [{ name: "Ruokailu", state: "now", state_text: "Nyt", starts_text: "18.00", ends_text: "19.15", delay_minutes: 0 }]; // prettier-ignore
    expect(draw("agenda_now", { items })).toContain("Nyt");
    expect(draw("agenda_now", { items })).toContain("päättyy 19.15");
    const countdown = draw("countdown", { label: "Finaali", chip: true, teams_left: 4, target_at: "2026-01-01T20:00:00Z" }); // prettier-ignore
    expect(countdown).toContain("Tänä iltana lavalla");
    expect(countdown).toContain("4 joukkuetta jäljellä");
    expect(countdown).toContain("Finaali alkaa");
    expect(countdown).toContain("Alkuun");
    expect(draw("countdown", { label: "Finaali", next_up: true })).toContain("Seuraavaksi lavalla");
    const stats = draw("stats", { online: 42, online_peak: { count: 50, time_text: "19.40" }, in_voice: 7, checked_in: 30 }); // prettier-ignore
    for (const text of [
      "Juuri nyt",
      "online",
      "huippu 50 · 19.40",
      "puhekanavilla",
      "paikalla",
      "42 vielä online",
    ])
      // prettier-ignore
      expect(stats).toContain(text);
    const numbers = draw("today_numbers", { title: "Tänään", day_text: "Lauantai", hours_played: 120, online_peak: { count: 50, time_text: "19.40" }, photos: 12 }); // prettier-ignore
    for (const text of [
      "Lauantai, tähän asti",
      "pelatut tunnit",
      "eniten online klo 19.40",
      "jaetut kuvat",
    ])
      // prettier-ignore
      expect(numbers).toContain(text);
  });

  it("say the labels, the venue and the crew's moments in Finnish", () => {
    setLanguage("fi");
    expect(draw("ticker", { text: "x" })).toBe("Tiedotex");
    expect(draw("ticker", { text: "x", urgent: true })).toBe("Kiireellinenx");
    expect(draw("ticker", { text: "x", updated: true })).toBe("Päivitettyx");
    const venue = draw("venue_info", { wifi: [{ ssid: "demo", password: null }], has_floor_plan: true }); // prettier-ignore
    expect(venue).toContain("Salasana tapahtuman sivuilla");
    expect(draw("leaderboard", { title: "x", corrected: true, from_crew: true })).toContain(
      "korjattu",
    );
    expect(draw("leaderboard", { title: "x", from_crew: true })).toContain("Tapahtuman tiimiltä");
    expect(draw("match_called", { label: "x" })).toContain("Ottelukutsu");
  });

  it("say the games in Finnish", () => {
    setLanguage("fi");
    const hot = draw("hot_game", { players: 12, rise: { by: "+4", from: 8, at_text: "19.20" }, follow: { label: "x" } }); // prettier-ignore
    for (const text of [
      "Suosittu juuri nyt",
      "pelaa juuri nyt",
      "aiemmin 8 klo 19.20",
      "ilmoitus, kun siitä tulee suosittu",
    ])
      // prettier-ignore
      expect(hot).toContain(text);
    expect(draw("now_playing", { games: [] })).toContain("Kukaan ei pelaa juuri nyt");
    const playing = draw("now_playing", { games: [{ name: "Shakki", players: 3 }], others: { players: 4 } }); // prettier-ignore
    for (const text of ["Pelataan nyt", "3pelaa", "Muut pelit"]) expect(playing).toContain(text);
    expect(draw("top_games", { window_hours: 6, games: [] })).toContain("Suosituimmat pelitviimeiset 6 h"); // prettier-ignore
    expect(draw("voice_rooms", { rooms: [{ name: "Lobby", busy: true, member_count: 9 }] })).toContain("Puhekanavat"); // prettier-ignore
  });
});

describe("a list row's tag in the screen's language (#1606)", () => {
  afterEach(() => setLanguage("en"));

  it("says new and rising as tag_text, the tag itself left for the look's class", async () => {
    const { liveView } = await import("../src/widget.js");
    const games = [{ name: "Demo Kart", tag: "new" }, { name: "Demo Racer", tag: "rising" }, { name: "Demo Quest" }]; // prettier-ignore
    setLanguage("fi");
    const fi = liveView("top_games", { games }, 0, "UTC").games as Record<string, unknown>[];
    expect(fi.map((g) => [g.tag, g.tag_text])).toEqual([["new", "uusi"], ["rising", "nousussa"], [undefined, undefined]]); // prettier-ignore
    const rooms = liveView("voice_rooms", { rooms: [{ name: "Aula", tag: "new" }] }, 0, "UTC");
    expect((rooms.rooms as Record<string, unknown>[])[0]?.tag_text).toBe("uusi");
    setLanguage("en");
    const en = liveView("top_games", { games }, 0, "UTC").games as Record<string, unknown>[];
    expect(en.map((g) => g.tag_text)).toEqual(["new", "rising", undefined]);
  });
});
