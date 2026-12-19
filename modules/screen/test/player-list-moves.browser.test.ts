/// <reference lib="dom" />
/**
 * Every list draws its moves as Top games does (#1030, D16–D20): ▲ and ▼ with the places, "new"
 * for a row new on the list, nothing for flat; Top games names its peak "peak: 4 players" in a
 * box roomy enough for the column; Right now's check-ins carry their arrow.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: { time: string; regions: { id: string; order: number[]; widgets: unknown[] }[] };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** `css` evaluated on the Pulse hero with `widget` drawing `view`. */
async function inHero<T>(widget: string, view: object, css: (box: Element) => T): Promise<T> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES.landscape);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  hero.order = [0];
  hero.widgets = [
    {
      widget,
      template: null,
      embed: null,
      dwell_seconds: 45,
      stale_after_seconds: null,
      view: { qr: null, stale: false, empty: false, ...view },
    },
  ];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
  try {
    await draw(page, state);
    await tick(page, 0);
    return await page.$eval(`.lanstage-widget--${widget}`, css);
  } finally {
    await page.close();
  }
}

/** Each row's marks as drawn: the marker and text of every shown move or tag. */
function marks(box: Element): string[][] {
  // A move's drawn trend marker (#1088), written ▲ or ▼; nothing for a tag. Inside: the page
  // runs this function's text, so it closes over nothing.
  const direction = (m: HTMLElement): string => {
    const shape = getComputedStyle(m, "::before");
    if (!shape.maskImage.includes("svg")) return "";
    return shape.transform === "none" ? "▲" : "▼";
  };
  return [...box.querySelectorAll(".lanstage-widget__row:not(.lanstage-widget__row--others)")].map(
    (row) =>
      [...row.querySelectorAll<HTMLElement>(".lanstage-widget__move, .lanstage-widget__tag")]
        .filter((m) => getComputedStyle(m).display !== "none")
        .map((m) => `${direction(m)}${m.textContent}`),
  );
}

describe.skipIf(browser === undefined)("every list's moves (#1030)", { timeout: 60_000 }, () => {
  it("Playing now draws ▲2 for moved 2 and new for a new game, nothing for flat", async () => {
    const games = [
      { game_id: "g_1", name: "Demo Game 1", players: 9, move: "up", moved: 2 },
      { game_id: "g_2", name: "Demo Game 2", players: 7, tag: "new" },
      { game_id: "g_3", name: "Demo Game 3", players: 5, move: "flat" },
      { game_id: "g_4", name: "Demo Game 4", players: 3, move: "down", moved: 1 },
    ];
    expect(await inHero("now_playing", { available: true, games }, marks)).toEqual([["▲2"], ["new"], [], ["▼1"]]); // prettier-ignore
  });

  it("Voice rooms likewise", async () => {
    const rooms = [
      { name: "Lobby", member_count: 9, move: "down", moved: 1 },
      { name: "Squad", member_count: 7, tag: "new" },
      { name: "Duo", member_count: 2, move: "flat" },
    ];
    expect(await inHero("voice_rooms", { rooms }, marks)).toEqual([["▼1"], ["new"], []]);
  });

  it('Top games reads "peak: 4 players" and "peak: 1 player" in the Pulse hero', async () => {
    const games = [
      { game_id: "g_1", name: "Demo Game 1", rank: 1, hours: 40, level: 10, move: "flat", peak_players: 4, peak_text: "peak: 4 players" }, // prettier-ignore
      { game_id: "g_2", name: "Demo Game 2", rank: 2, hours: 3, level: 1, move: "flat", peak_players: 1, peak_text: "peak: 1 player" }, // prettier-ignore
    ];
    const peaks = await inHero("top_games", { window_hours: 24, games }, (box) =>
      [...box.querySelectorAll<HTMLElement>(".lanstage-widget__peak")]
        .filter((p) => getComputedStyle(p).display !== "none")
        .map((p) => p.textContent),
    );
    expect(peaks).toEqual(["peak: 4 players", "peak: 1 player"]);
  });

  it("Right now draws an up arrow after its check-ins when checked_in_trend is up", async () => {
    const arrow = await inHero("stats", { checked_in: 164, checked_in_trend: "up" }, (box) => {
      const mark = box.querySelector(".lanstage-widget__stat:last-child .lanstage-widget__trend");
      return mark === null ? null : [mark.className, getComputedStyle(mark).display !== "none"];
    });
    expect(arrow).toEqual(["lanstage-widget__trend lanstage-widget__trend--up", true]);
  });

  it("draws two rows' names at title and their counts a step over number, a lone row's count at the large hero's display (#1030 D4, #1088 frame 10b)", async () => {
    const sizes = (box: Element) => {
      const u = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
      const at = (sel: string) => [...box.querySelectorAll(sel)].map((e) => (parseFloat(getComputedStyle(e).fontSize) / u).toFixed(1)); // prettier-ignore
      return { names: at(".lanstage-widget__row .lanstage-widget__name"), counts: at(".lanstage-widget__row .lanstage-widget__meta") }; // prettier-ignore
    };
    const game = (n: number) => ({ game_id: `g_${String(n)}`, name: `Demo Game ${String(n)}`, players: 10 - n }); // prettier-ignore
    expect(await inHero("now_playing", { available: true, games: [game(1), game(2)] }, sizes)).toEqual({ names: ["5.5", "5.5"], counts: ["12.0", "12.0"] }); // prettier-ignore
    // Two games grown into the large hero are frame 10b's banners: the count 1.5 × number beside
    // the name. A lone count there is a stat at display (D6).
    expect(await inHero("now_playing", { available: true, games: [game(1)] }, sizes)).toEqual({ names: ["5.5"], counts: ["16.0"] }); // prettier-ignore
  });
});
