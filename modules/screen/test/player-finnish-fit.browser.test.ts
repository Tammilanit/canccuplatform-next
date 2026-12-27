/// <reference lib="dom" />
/**
 * Long Finnish words obey the never-cut rule (#1606; E14 A of docs/briefs/step-14-hardening.md):
 * the widgets that carry the most of the platform's own words, said in Finnish (the player's
 * template words by the state's `tenant.language`, the server's texts from the catalog), in every
 * box they land in and in all eight presets, judged by the screen shots' checks: nothing cut,
 * small or faint, and nothing out of its box.
 */
import { readdir } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import {
  BOXES,
  VIEWS,
  claim,
  entry,
  inBox,
  measure,
  poolEntry,
  start,
  stop,
} from "./box-fill-kit.js";
import type { Box, Holds, State } from "./box-fill-kit.js";
import { presetCss, synthwaveCss } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { viewOf } from "../src/compose/widgets.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { words } from "../src/compose/words.js";
import { POOL_NOW } from "./pool-facts.js";

const browser = await start();
afterAll(stop);

const fi = words("fi");
const THEMES = ["default", "daylight", "cozy-lan", "esports", "level-up", "synthwave", "arcade", "terminal"]; // prettier-ignore
const BOX_LIST: Box[] = ["Pulse hero", "Pulse rail", "Dashboard hero", "Dashboard box"];

/** A preset as a screen gets it: its colours and its own CSS; Synthwave with its display face too. */
async function lookOf(theme: string): Promise<string> {
  if (theme === "synthwave") return synthwaveCss();
  // The default look's own face, the browser's system-ui, as the stack's shots draw it: wider than
  // the face the other presets are pinned to.
  if (theme === "default")
    return (await presetCss(theme)) + ":root{--lanstage-font-body:system-ui,sans-serif;--lanstage-font-heading:system-ui,sans-serif;--lanstage-font-display:system-ui,sans-serif}"; // prettier-ignore
  const dir = new URL(`../../../events/demo/themes/${theme}/css/`, import.meta.url);
  const files = await readdir(dir).catch(() => [] as string[]);
  return presetCss(theme, files.filter((f) => f.endsWith(".css")).sort());
}

/** The food box as compose says it in Finnish (src/compose/food.ts). */
const food = (): Holds => ({
  entry: entry("food_status", {
    ...(VIEWS.food() as { view: Record<string, unknown> }).view,
    title: fi("food.title"),
    big_label: fi("food.lead.closes"),
    big_text: "18.11",
    countdown_label: fi("food.lead.closes_in"),
    orders: [
      {
        state: "open",
        seq: 1,
        pizzeria_name: "Demo Pizzeria",
        status_text: fi("food.status.open", { time: "18.11", n: 9 }),
        detail_text: fi("food.pizzas", { n: 9 }),
      },
    ],
    join: { url: "https://demo.example/pizza/orders/o1", label: fi("food.join"), image_url: null },
  }),
});

const ahead = (minutes: number) => new Date(POOL_NOW.getTime() + minutes * 60_000).toISOString();
const item = (id: string, title: string, inMinutes: number, kind = "other"): AgendaItem => ({ id, title, kind, starts_at: ahead(inMinutes), ends_at: ahead(inMinutes + 60), delay_minutes: 0, location: "Lava", visibility: "public" }); // prettier-ignore
const side = (name: string, won: string, score: number | null) => ({ name, names: [], members: [], score, won }); // prettier-ignore
/** A bracket's match as the tournament's read gives it, its spot in parts (contracts/tournament.md). */
const match = (n: number, round: number, place: number | string, state: string, a: string, b: string) => ({ label: `Round ${String(round)} · ${String(n)}`, round_side: "upper", round_place: place, match_number: n, round, state, live: state === "playing", winner: state === "scored" ? a : null, teams: [side(a, "open", 2), side(b, "open", 1)] }); // prettier-ignore
const PLAYERS = ["Kestrel", "Juno", "Nova", "Pike", "Wren", "Player Two", "Orion", "Lyra", "Vega", "Atlas"]; // prettier-ignore
const TOURNEY: TourneyFeed = {
  phase: null,
  finalists: null,
  changes_at: null,
  progress: { mode: "heats", title: "Demo Game Cup", session: { id: "ts_2", name: "Space Duel Heat 2" }, heat: 2, heats: 4, heats_done: 1, heats_live: 1, matches_done: 1, matches_total: 4, text: "Heat 2 of 4", line: "Heat 1 done · heat 2 live", final_at: ahead(26 * 60) }, // prettier-ignore
  leaderboard: { title: "Demo Game Cup", tournament_id: "t_1", rows: PLAYERS.map((name, i) => ({ rank: i + 1, name, points: 30 - 3 * i, is_finalist: i < 4 })) }, // prettier-ignore
  bracket: { title: "Demo Arena 2v2", session: { id: "ts_1", game_name: "Demo Arena", status: "running" }, matches: [match(1, 1, 1, "scored", "Kestrel", "Juno"), match(2, 1, 1, "scored", "Nova", "Pike"), match(1, 2, "semi-final", "playing", "Kestrel", "Nova"), match(2, 2, "semi-final", "waiting", "Wren", "Orion")] }, // prettier-ignore
};
// The evening's stories as the tournament sends them (#1648): the parts beside the English, the
// wordiest of each (the longest stat, a long headline), Screen words them in Finnish.
const card = (name: string, points: number, headline_kind: string, headline_n: number | null) => ({ name, initial: name[0], badges: [{ text: "Podium ×5", kind: "podium", n: 5 }, { text: "First win", kind: "first_win", n: 1 }, { text: "Win streak ×3", kind: "streak", n: 3 }], points, best: { place: "1st", rank: 1, session: "Space Duel Heat 2" }, photo_url: null, headline: "", headline_kind, headline_n }); // prettier-ignore
const statCard = (stat: string, value: number) => ({ stat, title: "", name: "Player Two", initial: "P", value, text: "", session: "Demo Arena 2v2 Alkuerät" }); // prettier-ignore
const STORIES = {
  spotlights: { title: "Spotlight", cards: [card("Player Two", 1, "podiums", 12), card("Kestrel", 24, "most_mvps", null), card("Orion", 3, "first_win", null)] }, // prettier-ignore
  stat_highlights: { title: "Tonight's numbers", cards: [statCard("assists", 12), statCard("score", 31120), statCard("deaths", 1)] }, // prettier-ignore
  rivalry: { title: "Rivalry", a: { name: "Player Two", initial: "P", wins: 12 }, b: { name: "Kestrel", initial: "K", wins: 11 }, played: 23, text: "" }, // prettier-ignore
  climber: { title: "Biggest climber", name: "Player Two", initial: "P", before: 103, after: 21, delta: 82, points: 9, text: "" }, // prettier-ignore
  recap: { title: "Recap", session: { id: "ts_2", name: "Demo Arena 2v2 Alkuerät" }, winner: "Player Two", podium: [1, 2, 3].map((rank) => ({ place: "", rank, name: PLAYERS[rank] ?? "", initial: "J", points: 4 - rank })), awards: [{ text: "MVP · Player Two +2" }], stat: { text: "", kind: "assists", name: "Player Two", value: 12 } }, // prettier-ignore
  best_moments: { title: "Best moments", photo_url: null, moments: [{ kind: "stat", stat: "assists", value: 12, kicker: "Demo Arena 2v2 Alkuerät", headline: "", name: "Player Two", initial: "P" }, { kind: "winner", kicker: "Space Duel Heat 2", headline: "", name: "Player Two", initial: "P" }] }, // prettier-ignore
};
/** The facts a Finnish event's screens compose from: the run of show and the tournament's read. */
const FACTS_FI: ZoneFacts = {
  now: POOL_NOW,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  lang: "fi",
  logoUrl: null,
  agenda: {
    current: [{ ...item("a", "Demo Game Cup, alkulohkot", -30, "tournament"), ends_at: ahead(45) }],
    next: [item("b", "Pizzatilaukset sulkeutuvat", 20), item("c", "Pubivisa", 90), item("d", "Demo Game Cup, suurfinaali", 150, "tournament")], // prettier-ignore
    later: [item("e", "Palkintojenjako", 240), item("f", "Asukilpailu", 300)],
  },
  venue: null,
  ticker: { text: null, until: null, source: null },
  tourney: { ...TOURNEY, ...STORIES },
};
/** A box's view as compose says it in Finnish. */
const composed = (type: string, facts: ZoneFacts = FACTS_FI): Holds => ({ entry: entry(type, viewOf(type, {}, facts)) }); // prettier-ignore
/** The header's chips as compose says them in Finnish (src/compose/chips.ts): food and quiet hours. */
const CHIPS_FI = [
  { kind: "food", label: fi("chips.food.label"), text: fi("chips.food.text", { seq: 12 }), time: fi("chips.food.closes", { time: "20.30" }), detail: "Demo Pizzeria", at: ahead(20) }, // prettier-ignore
  { kind: "quiet_hours", label: fi("chips.quiet.label"), text: "Hiljaiset tunnit", time: fi("chips.quiet.from", { time: "20.45" }), detail: null, at: ahead(25) }, // prettier-ignore
];
const withChips = (state: State): void => {
  for (const r of (
    state as { regions: { widgets: { widget: string; view: Record<string, unknown> }[] }[] }
  ).regions)
    // prettier-ignore
    for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips: CHIPS_FI };
};

/**
 * The boxes a view is judged in. The evening's stories in the Pulse's hero and rail, where the
 * stack's English shots hold them whole (test/stack/handed-show.mjs): in the Dashboard's boxes
 * they run out in English too, a matter of the layout, not the language (#1648, Follow-up).
 */
type View = Holds & { edit?: (state: State) => void; boxes?: Box[] };
const PULSE: Box[] = ["Pulse hero", "Pulse rail"];

const VIEWS_FI: Record<string, () => View> = {
  countdown: () => ({ entry: VIEWS.countdown() }),
  food,
  stats: () => ({ entry: VIEWS.stats() }),
  // Right now as the Dashboard's sample hands it (test/stack/handed.mjs): a rush under the online
  // count, and the peaks' times as a Finnish event says them.
  stats_rush: () => {
    const { view } = VIEWS.stats() as { view: Record<string, Record<string, unknown>> };
    return {
      entry: entry("stats", {
        ...view,
        rush: { by: 12, minutes: 10, text: fi("stats.rush", { by: 12, minutes: 10 }) },
        online_peak: { ...view.online_peak, time_text: "01.30" },
        in_voice_peak: { ...view.in_voice_peak, time_text: "23.00" },
      }),
    };
  },
  top_games: () => ({ entry: poolEntry("top_games", 5) }),
  hot_game: () => ({ entry: VIEWS.hot_game() }),
  // The header's chips over every box: judged with the page, beside the box's countdown.
  header_chips: () => ({ entry: VIEWS.countdown(), edit: withChips }),
  run_of_show: () => composed("agenda_now"),
  tournament_progress: () => composed("tournament_progress"),
  tournament_progress_bracket: () => composed("tournament_progress", { ...FACTS_FI, tourney: { ...TOURNEY, progress: { mode: "bracket", title: "Demo Game Cup", session: { id: "ts_1", name: "Demo Arena 2v2" }, round: 2, rounds: 3, matches_done: 3, matches_total: 6, text: "Round 2 of 3 · 3 of 6 matches done" } } }), // prettier-ignore
  leaderboard: () => composed("leaderboard"),
  bracket: () => composed("bracket"),
  // The evening's stories in Finnish (#1648).
  ...Object.fromEntries(["player_spotlight", "stat_highlight", "rivalry", "climber", "session_recap", "best_moments"].map((t) => [t, () => ({ ...composed(t), boxes: PULSE })])), // prettier-ignore
};

/** Whether a heading's words and the text beside it on its line (top games' window) overlap. */
function headingCrowded(): boolean {
  const ink = (selector: string) => {
    const el = document.querySelector(selector);
    if (el === null) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  const a = ink(".lanstage-widget__title");
  const b = ink(".lanstage-widget__subtitle");
  if (a === null || b === null || a.width === 0 || b.width === 0) return false;
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

const inFinnish = (state: State): void => {
  (state as { tenant?: Record<string, unknown> }).tenant = {
    ...((state as { tenant?: Record<string, unknown> }).tenant ?? {}),
    language: "fi",
  };
};

// The fit is judged on what a Finnish event's boxes hold: nothing empty, every box in Finnish.
describe("the Finnish boxes the fit is judged on", () => {
  it("compose the run of show and the tournament's boxes in Finnish", () => {
    const view = (name: string) => (VIEWS_FI[name]?.() as { entry: { view: Record<string, unknown> } }).entry.view; // prettier-ignore
    expect(view("run_of_show")).toMatchObject({ empty: false, title: fi("agenda.now_and_next") });
    expect(view("tournament_progress")).toMatchObject({ empty: false, text: "Erä 2/4" });
    expect(view("tournament_progress_bracket")).toMatchObject({ empty: false, text: "Kierros 2/3 · 3/6 ottelua pelattu" }); // prettier-ignore
    expect(view("leaderboard").rows).toHaveLength(10);
    expect((view("bracket").matches as { label: string }[]).map((m) => m.label)).toEqual(["Yläkaavion kierros 1 · Ottelu 1", "Yläkaavion kierros 1 · Ottelu 2", "Yläkaavion välierä · Ottelu 1", "Yläkaavion välierä · Ottelu 2"]); // prettier-ignore
    expect(view("player_spotlight")).toMatchObject({ empty: false, title: "Valokeilassa" });
    expect(view("stat_highlight")).toMatchObject({ empty: false, title: "Illan luvut" });
    expect(view("climber")).toMatchObject({ empty: false, text: "103. → 21. tänä iltana" });
    expect(view("best_moments")).toMatchObject({ empty: false, title: "Parhaat hetket" });
  });
});

describe.skipIf(browser === undefined)("the screens in Finnish", { timeout: 300_000 }, () => {
  it.each(THEMES)("never cut a Finnish word in %s", async (theme) => {
    const css = await lookOf(theme);
    const found: string[] = [];
    for (const [name, holds] of Object.entries(VIEWS_FI))
      for (const box of holds().boxes ?? BOX_LIST) {
        const view = holds();
        const f = await inBox(
          box,
          view,
          async (page) => ({
            lang: await page.evaluate(() => document.documentElement.lang),
            ...(await measure(page, BOXES[box].id)),
            problems: judgePage(await page.evaluate(collectSamples)),
            crowded: await page.evaluate(headingCrowded),
          }),
          css,
          (state) => {
            inFinnish(state);
            view.edit?.(state);
          },
        );
        expect(f.lang, "the player speaks the state's language").toBe("fi");
        if (f.crowded) found.push(`${name} in ${box}: its heading runs into the text beside it`);
        if (!f.whole) found.push(`${name} in ${box}: runs out of its box`);
        for (const p of f.problems) found.push(`${name} in ${box}: ${p}`);
      }
    expect(found).toEqual([]);
  });

  // A face wider than the one pinned here (CI's system-ui, a hall PC's): the heading's letters
  // spaced out stand in for it, so "Suosituimmat pelit" leaves no room for "viimeiset 96 h" on its line.
  it("drops Top games' window under its heading when the heading leaves it no room", async () => {
    const css = await lookOf("default");
    const wide = `${css}.lanstage-widget--top_games>.lanstage-widget__title{letter-spacing:0.9em}`;
    // The Pulse hero has room beside its heading in any face; a rail with the wide heading has none.
    for (const [box, look, under] of [
      ["Pulse hero", css, false],
      ["Pulse rail", wide, true],
    ] as const) {
      const f = await inBox(
        box,
        { entry: poolEntry("top_games", 5) },
        async (page) => ({
          crowded: await page.evaluate(headingCrowded),
          under: await page.evaluate(() => document.querySelector<HTMLElement>(".lanstage-widget--top_games")?.dataset.windowLine !== undefined), // prettier-ignore
          problems: judgePage(await page.evaluate(collectSamples)),
        }),
        look,
        inFinnish,
      );
      expect(f, under ? "a wide heading in a rail" : "the hero").toEqual({ crowded: false, under, problems: [] }); // prettier-ignore
    }
  });

  // The hot game's chip, "Suosittu juuri nyt", in a face wider than the one pinned here (CI's
  // system-ui cut it in Pulse's rail and Dashboard's box): its letters spaced out stand in for it.
  it.each(THEMES)(
    "wraps the hot game's chip, never cuts it, in a wide face in %s",
    async (theme) => {
      const wide = `${await lookOf(theme)}.lanstage-widget__hot-chip{letter-spacing:0.6em}`;
      const found: string[] = [];
      for (const size of [
        [1920, 1080],
        [2560, 1440],
      ] as [number, number][])
        for (const box of ["Pulse rail", "Dashboard box"] as Box[]) {
          const f = await inBox(
            box,
            { entry: VIEWS.hot_game() },
            async (page) => ({
              ...(await measure(page, BOXES[box].id)),
              problems: judgePage(await page.evaluate(collectSamples)),
            }),
            wide,
            inFinnish,
            size,
          );
          const at = `${box} at ${size.join(" × ")}`;
          if (!f.whole) found.push(`${at}: runs out of its box`);
          for (const p of f.problems) found.push(`${at}: ${p}`);
        }
      expect(found).toEqual([]);
    },
  );

  // One long compound word, as Finnish writes them (the demo event's crew message in Finnish,
  // scripts/demo-screenshots-finnish-event.mjs): wider than a rail card in a wide display font.
  it.each(THEMES)("steps a long Finnish word down inside a rail card in %s", async (theme) => {
    const css = await lookOf(theme);
    const card = claim("rail", "announcement", { title: "Palkintoarvonta lavalla", body: "Ota arpasi mukaan", level: "info" }); // prettier-ignore
    const found: string[] = [];
    for (const box of ["Pulse rail", "Dashboard box"] as Box[]) {
      const f = await inBox(
        box,
        { claim: card },
        async (page) => ({
          ...(await measure(page, BOXES[box].id)),
          problems: judgePage(await page.evaluate(collectSamples)),
        }),
        css,
        inFinnish,
      );
      if (!f.whole) found.push(`${box}: runs out of its box`);
      for (const p of f.problems) found.push(`${box}: ${p}`);
    }
    expect(found).toEqual([]);
  });
});
