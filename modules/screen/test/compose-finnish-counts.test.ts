/**
 * The counting boxes in the event's language (#1606): the graphs' labels and hours, "Today in
 * numbers", Right now's peaks and rush, the late numbers' "as of", the top games, the hot game's
 * QR, the hub QR and the milestone's card and full screen say Finnish words and Finnish times.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_HOLDS } from "../src/compose/arc.js";
import { botGraphFields, graphSettings } from "../src/compose/activity.js";
import type { BotHour } from "../src/compose/bot-hours.js";
import { dayTextOf } from "../src/compose/day-text.js";
import { milestoneClaim } from "../src/compose/milestone-full.js";
import { milestoneView } from "../src/compose/milestones.js";
import { HUB_QR_PATH } from "../src/compose/layout-parts.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = Date.parse("2026-12-11T21:07:00Z");
const HOUR = 3600_000;

const facts = (over: Partial<ZoneFacts> = {}): ZoneFacts => ({
  now: new Date(NOW),
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  lang: "fi",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  holds: DEFAULT_HOLDS,
  ...over,
});

const hours = (n: number): BotHour[] =>
  Array.from({ length: n }, (_, i) => ({
    hour: new Date(Math.floor(NOW / HOUR) * HOUR - (n - 1 - i) * HOUR).toISOString(),
    online: 10 + i,
    in_voice: 5,
    messages: 3,
    player_hours: 4 + i,
    top_game: "Demo Game",
  }));

describe("the graphs in Finnish", () => {
  it("label the graph and say its peak and hours the Finnish way", () => {
    const s = graphSettings({ metric: "games", window: 48, type: "area" });
    const g = botGraphFields(s, hours(30), 168, "Europe/Helsinki", NOW, 177, "fi");
    expect(g?.label).toBe("Pelit · 48 h");
    expect(String(g?.meta)).toMatch(/^huippu 33 h · (ma|ti|ke|to|pe|la|su) \d{2}\.\d{2}$/);
    const ticks = (g?.points as { tick_text?: string; time_text: string }[]).map((p) => p.time_text); // prettier-ignore
    expect(ticks.every((t) => /^\d{2}\.\d{2}$/.test(t))).toBe(true);
    const day = graphSettings({ metric: "online", window: "event", type: "hour_by_day" });
    const d = botGraphFields(day, hours(30), 168, "Europe/Helsinki", NOW, 177, "fi");
    expect(d?.label).toBe("Linjoilla · tunneittain päivittäin");
    expect(String(d?.meta)).toMatch(/^vilkkain (ma|ti|ke|to|pe|la|su) \d{2}\.\d{2}$/);
    expect((d?.days as { day_text: string }[]).map((x) => x.day_text)).toContain("pe");
  });

  it("names the day of Today in numbers in Finnish", () => {
    expect(dayTextOf(NOW, "Europe/Helsinki", "fi")).toBe("perjantai");
    expect(dayTextOf(NOW, "Europe/Helsinki")).toBe("Friday");
    const today = viewOf("today_numbers", {}, facts({ phase: "wind_down", photosToday: 3 }));
    expect(today).toMatchObject({ title: "Päivä numeroina", day_text: "perjantai" });
  });
});

describe("the bot's boxes in Finnish", () => {
  it("say Right now's peak time, its rush and a late count's time", () => {
    const stats = { online: 40, online_peak: { count: 50, at: "2026-12-11T18:30:00Z", time_text: "20:30" }, rush: { by: 12, minutes: 10, text: "+12 in 10 min" } }; // prettier-ignore
    const v = viewOf("stats", {}, facts({ stats }));
    expect(v).toMatchObject({ online_peak: { time_text: "20.30" }, rush: { text: "+12 10 minuutissa" } }); // prettier-ignore
    const late = viewOf("stats", {}, facts({ stats, botLate: { presence: { state: "late", as_of: Date.parse("2026-12-11T21:00:00Z") } } })); // prettier-ignore
    expect(late.as_of_text).toBe("tilanne klo 23.00");
  });

  it("say the top games' peak and the hot game's QR in Finnish", () => {
    const topGames = { window_hours: 24, games: [{ game_id: "g", name: "Demo Game", rank: 1, hours: 9, level: 10, peak_players: 7, peak_text: "peak: 7 players" }] }; // prettier-ignore
    expect(viewOf("top_games", {}, facts({ topGames })).games).toMatchObject([{ peak_text: "huippu: 7 pelaajaa" }]); // prettier-ignore
    const surges = [{ game: { id: "g", name: "Demo Game" }, started_at: new Date(NOW - 10_000).toISOString(), players: 9, from: null, minutes: [] }]; // prettier-ignore
    expect(viewOf("hot_game", {}, facts({ surges: surges as never }))).toMatchObject({ follow: { label: "Seuraa peliä" } }); // prettier-ignore
    expect(viewOf("qr", { url: HUB_QR_PATH }, facts())).toMatchObject({
      label: "Mitä nyt tapahtuu",
    });
  });
});

describe("the milestone in Finnish", () => {
  const card = (over: Record<string, unknown> = {}) => ({
    ...milestoneView([{ kind: "online", value: 1000, reached_at: NOW }], NOW).view,
    ...over,
  });

  it("says the card in its box and its full screen", () => {
    const later = facts({ now: new Date(NOW + 120_000), milestone: card() });
    expect(viewOf("milestone", {}, later)).toMatchObject({ value_text: "1\u00a0000", label: "linjoilla", text: "1\u00a0000 linjoilla", reached_text: "saavutettu klo 23.07" }); // prettier-ignore
    const m = card({ since: "2026-12-11T14:00:00Z", top_game: { name: "Demo Game", hours: 1412 } });
    const claim = milestoneClaim(facts({ now: new Date(NOW + 5000), milestone: m, stats: { online: 218 } })); // prettier-ignore
    expect(claim?.content).toMatchObject({
      label: "linjoilla",
      full: {
        kicker: "Uusi ennätys",
        label: "linjoilla yhtä aikaa",
        reached_text: "ovet avattiin pe klo 16.00 · saavutettu klo 23.07",
        tiles: [
          { value: "1\u00a0412 h", label: "Demo Game, eniten" },
          { value: "218", label: "linjoilla nyt" },
          { value: "1\u00a0500", label: "seuraava tavoite" },
        ],
      },
    });
  });

  it("names a game's milestone by its game", () => {
    const m = milestoneView([{ kind: "game", value: 50, subject: "Demo Game", reached_at: NOW }], NOW).view; // prettier-ignore
    expect(viewOf("milestone", {}, facts({ milestone: m }))).toMatchObject({ label: "pelaa peliä Demo Game" }); // prettier-ignore
  });
});
