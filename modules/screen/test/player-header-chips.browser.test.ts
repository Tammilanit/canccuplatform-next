/// <reference lib="dom" />
/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips): beside the date and
 * time, two at a time, nearest first, turning every 8 s, never over the clock: short of room a
 * chip drops its detail first, then the second chip goes.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright-core";
import {
  bundle,
  draw,
  fontFace,
  launch,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";
import type { Bundle } from "./player-browser.js";
import { guardDrawn } from "./stack/guard.mjs";

type Json = Record<string, unknown>;
interface State {
  time: string;
  regions: { id: string; widgets: { widget: string; view: Json }[] }[];
}

const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;
/** The Dashboard's header in two halves: the clock's box is the right one (#1088, the stack's shot). */
const DASHBOARD = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as State;

/**
 * One font on every machine (as box-fill-kit's): the player's `system-ui` is a much wider face on
 * the CI runner, and the room measured here is the header's or the box's.
 */
const FONTS = Promise.all([
  fontFace("level-up", "exo-2-500.woff2", "t-body"),
  fontFace("level-up", "chakra-petch-700.woff2", "t-display"),
]).then(
  (faces) =>
    faces.join("") +
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-display";--lanstage-font-display:"t-display"}',
);

/** Daylight's faces as theming serves its pair (events/demo/themes/daylight: space-inter). */
async function daylightCss(): Promise<string> {
  const face = async (file: string, family: string, weight: number) => {
    const bytes = await readFile(
      new URL(`../../theming/fonts/space-inter/${file}`, import.meta.url),
    );
    return `@font-face{font-family:"${family}";font-weight:${String(weight)};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
  };
  const faces = await Promise.all([
    face("space-grotesk-700.woff2", "t-heading", 700),
    face("inter-400.woff2", "t-body", 400),
    face("inter-700.woff2", "t-body", 700),
  ]);
  return `${faces.join("")}:root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-heading";--lanstage-font-display:"t-heading"}`;
}

const browser: Browser | undefined = await launch();
const code: Bundle | undefined = browser === undefined ? undefined : await bundle();
afterAll(() => browser?.close());

const chip = (text: string, time: string, detail: string | null = "Demo Pizzeria"): Json => ({
  kind: "food",
  label: "Food",
  text,
  time,
  detail,
  at: "2026-03-14T20:00:00Z",
});

interface Drawn {
  shown: string[];
  details: number;
  overlaps: boolean;
  /** Whether the shown chips, the date and the time share one line inside the clock's box. */
  oneLine: boolean;
  /** Whether the date is drawn. */
  date: boolean;
}

async function header(
  chips: Json[],
  size: [number, number],
  ms = 0,
  css = "",
  base: State = PULSE,
): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(base);
  for (const r of state.regions)
    for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips };
  const page = await screenPage(browser, code, size, Date.parse(state.time), (await FONTS) + css);
  try {
    await draw(page, state);
    await page.waitForTimeout(200);
    await tick(page, ms);
    return await page.evaluate(() => {
      const clock = document.querySelector<HTMLElement>(".lanstage-widget--clock");
      const visible = (el: Element) => el.getClientRects().length > 0;
      const chips = [...(clock?.querySelectorAll<HTMLElement>(".lanstage-widget__chip") ?? [])];
      const shown = chips.filter(visible);
      const time = [...(clock?.querySelectorAll(":scope > .lanstage-widget__meta, :scope > .lanstage-widget__big") ?? [])].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0); // prettier-ignore
      const overlaps = shown.some((c) => {
        const r = c.getBoundingClientRect();
        return time.some((t) => r.right > t.left + 1 && r.left < t.right - 1);
      });
      const mid = (r: DOMRect) => r.top + r.height / 2;
      const parts = [...shown.map((c) => c.getBoundingClientRect()), ...time];
      const oneLine =
        clock !== null &&
        clock.scrollHeight <= clock.clientHeight + 1 &&
        parts.every((r) => Math.abs(mid(r) - mid(time[time.length - 1] ?? r)) < r.height / 2);
      return {
        oneLine,
        date: [...(clock?.querySelectorAll(":scope > .lanstage-widget__meta") ?? [])].some(visible),
        shown: shown.map((c) => c.querySelector(".lanstage-widget__chip-text")?.textContent ?? ""),
        details: shown.filter((c) =>
          [...c.querySelectorAll(".lanstage-widget__chip-detail")].some(visible),
        ).length,
        overlaps,
      };
    });
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the header's chips", { timeout: 120_000 }, () => {
  it("shows none when nothing is due", async () => {
    expect((await header([], [1920, 1080])).shown).toEqual([]);
  });

  it("shows two at a time, nearest first, and turns every 8 s", async () => {
    // Room for two: chips drawn small for the test (the Pulse header has room for one at 1920).
    const small = ".lanstage-widget__chip { font-size: 16px !important; }";
    const three = [1, 2, 3].map((n) => chip(`Order ${String(n)}`, "20:10", null));
    // The turn follows the server's clock, as every screen of the zone does: the two turns
    // alternate, the nearest two together.
    const first = await header(three, [1920, 1080], 0, small);
    const next = await header(three, [1920, 1080], 8000, small);
    const turns = [first.shown, next.shown].sort((a, b) => b.length - a.length);
    expect(turns).toEqual([["Order 1", "Order 2"], ["Order 3"]]);
  });

  it("short of room for two, shows one at a time, turning", async () => {
    const three = [1, 2, 3].map((n) => chip(`Pizza order ${String(n)}`, "closes 20:10"));
    const first = await header(three, [1920, 1080]);
    const next = await header(three, [1920, 1080], 8000);
    expect(first.shown).toHaveLength(1);
    expect(next.shown).toHaveLength(1);
    expect(next.shown).not.toEqual(first.shown);
  });

  it("never covers the date and time, at 1920 and 2560", async () => {
    const long = [
      chip("Pizza order 12", "arrives ≈ 23:30", "Demo Pizzeria of the Long Name"),
      chip("Quiet hours", "from 01:00", null),
    ];
    for (const size of [
      [1920, 1080],
      [2560, 1440],
    ] as [number, number][]) {
      const drawn = await header(long, size);
      expect(drawn.overlaps, String(size[0])).toBe(false);
      // The date never gives way (the lead's plan-vs-build check): a chip this long has no room
      // beside it in the half header, so it waits rather than take the date's place.
      expect(drawn.date, String(size[0])).toBe(true);
    }
  });

  it("keeps the date and time on the chip's line in the Dashboard's half header", async () => {
    const two = [chip("Pizza order 2", "closes 14:55"), chip("Quiet hours", "from 15:10", null)];
    for (const size of [
      [1920, 1080],
      [2560, 1440],
    ] as [number, number][]) {
      const drawn = await header(two, size, 0, "", DASHBOARD);
      expect(drawn.oneLine, String(size[0])).toBe(true);
      expect(drawn.date, String(size[0])).toBe(true);
      expect(drawn.shown.length, String(size[0])).toBeGreaterThan(0);
    }
  });

  // A Finals tag with no room never takes the timed chips with it (#1730): it gives way alone.
  it("keeps the food chip in the Dashboard's half header beside a Finals tag with no room", async () => {
    const champions = { kind: "finals", label: "The Finals", text: "Champions: Kettujen Kuningaskunta 7", time: "", detail: null, at: "" }; // prettier-ignore
    for (const ms of [0, 8000, 16000]) {
      const drawn = await header([chip("Pizza order 2", "closes 14:55"), champions], [1920, 1080], ms, "", DASHBOARD); // prettier-ignore
      expect(drawn.shown, String(ms)).toEqual(["Pizza order 2"]);
      expect(drawn.date).toBe(true);
      expect(drawn.overlaps).toBe(false);
    }
  });

  // Synthwave's wide display face (the lead's pvb-header-chips shot, #1088): the half header
  // shows a chip, the date and the time together, as every frame does; the date never gives way.
  // (Its time alone is taller than the header's content box, chips or none, so the one-line check
  // is not for it.)
  it("shows a chip, the date and the time in the Dashboard's half header in Synthwave too", async () => {
    const two = [chip("Pizza order 2", "closes 22:45"), chip("Quiet hours", "from 22:58", null)];
    const drawn = await header(two, [1920, 1080], 0, await synthwaveCss(), DASHBOARD);
    expect(drawn.shown.length).toBeGreaterThan(0);
    expect(drawn.date).toBe(true);
    expect(drawn.overlaps).toBe(false);
  });

  it("keeps one chip away when the clock is redrawn mid-turn with the same chips", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const two = [chip("Pizza order 2", "closes 14:55"), chip("Quiet hours", "from 15:10", null)];
    const state = structuredClone(DASHBOARD);
    for (const r of state.regions)
      for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips: two };
    const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await FONTS);
    try {
      await draw(page, state);
      await tick(page, 0);
      const shown = () =>
        page.evaluate(
          () =>
            [...document.querySelectorAll<HTMLElement>(".lanstage-widget--clock > .lanstage-widget__chip")].filter((c) => c.getClientRects().length > 0).length, // prettier-ignore
        );
      const before = await shown();
      // New text, same count: the clock is redrawn in place (an identical state draws nothing).
      const again = structuredClone(state);
      for (const r of again.regions)
        for (const w of r.widgets)
          if (w.widget === "clock")
            w.view = { ...w.view, chips: two.map((c) => ({ ...c, time: "being ordered" })) };
      await draw(page, again);
      await tick(page, 1000);
      expect(before).toBe(1);
      expect(await shown()).toBe(1);
    } finally {
      await page.close();
    }
  });

  // The date stands beside a chip in the half header, and stays when the last chip leaves and the
  // clock is redrawn in place (the review of #1091; the lead's plan-vs-build check).
  it("keeps the date beside a chip and after the last chip leaves", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const withChips = (chips: Json[]) => {
      const state = structuredClone(DASHBOARD);
      for (const r of state.regions)
        for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips };
      return state;
    };
    const state = withChips([chip("Pizza order 2", "closes 14:55")]);
    const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await FONTS);
    try {
      const date = () =>
        page.evaluate(
          () =>
            [...document.querySelectorAll(".lanstage-widget--clock > .lanstage-widget__meta")].filter((m) => m.getClientRects().length > 0).length, // prettier-ignore
        );
      await draw(page, state);
      await tick(page, 0);
      expect(await date()).toBe(1);
      await draw(page, withChips([]));
      await tick(page, 1000);
      expect(await date()).toBe(1);
    } finally {
      await page.close();
    }
  });

  // The layout guard waits for its chips view drawn (test/stack/guard.mjs, #1161). In Daylight's
  // faces the Dashboard's half header has no room for a chip beside the date and time at either
  // size, so once the faces are in it shows none; a wait for a chip passed only when it caught
  // the chip drawn in the fallback face before the theme's arrived, and timed out otherwise.
  it("meets the layout guard's wait in Daylight, where the half header shows none", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const two = [chip("Pizza order 2", "closes 08:52"), chip("Quiet hours", "from 09:05", null)];
    const state = structuredClone(DASHBOARD);
    for (const r of state.regions)
      for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips: two };
    const wait = guardDrawn("dashboard-header-chips", "daylight");
    for (const size of [
      [1920, 1080],
      [2560, 1440],
    ] as [number, number][]) {
      const page = await screenPage(browser, code, size, Date.parse(state.time), await daylightCss()); // prettier-ignore
      try {
        await draw(page, state);
        await tick(page, 1000);
        expect(await page.locator(wait).first().isVisible(), String(size[0])).toBe(true);
      } finally {
        await page.close();
      }
    }
  });

  // The shots' wait for the chips view, the guard's too (redesign-shots.mjs, chipsDrawn; #1535). In Synthwave's faces
  // the room beside the date and the time turns on the date's width: with the shots' two chips the
  // one lean chip had 8 to 47 px to spare at 1920 in December, but on some dates none at either
  // size ("Mon 20 Sept" leaves it 19 px short at 1920 and 42 at 2560), and at 2560 glyph advances
  // rounded to whole pixels widen the text more than the box ("Sun 20 Dec", "Wed 23 Dec": 6–8 px
  // short, the nights the wait timed out). There the header shows none, as it should.
  it("meets the shots' wait in Synthwave on a date with no room for a chip", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const at = (now: number, min: number) => new Date(now + min * 60_000).toISOString();
    const hhmm = (ms: number) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms); // prettier-ignore
    const wait = guardDrawn("dashboard-header-chips", "synthwave");
    for (const [iso, size] of [
      ["2027-09-20T09:20:00Z", [1920, 1080]],
      ["2027-09-20T09:20:00Z", [2560, 1440]],
      ["2026-12-23T09:20:00Z", [2560, 1440]],
    ] as [string, [number, number]][]) {
      const now = Date.parse(iso);
      const state = structuredClone(DASHBOARD);
      state.time = iso;
      // The shots' chips (redesign-shots.mjs, withChips), 12 and 25 minutes ahead.
      const chips = [
        { ...chip("Pizza order 2", `closes ${hhmm(now + 12 * 60_000)}`), at: at(now, 12) },
        { ...chip("Quiet hours", `from ${hhmm(now + 25 * 60_000)}`, null), kind: "quiet_hours", label: "Quiet", at: at(now, 25) }, // prettier-ignore
      ];
      for (const r of state.regions)
        for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips };
      const page = await screenPage(browser, code, size, now, await synthwaveCss());
      try {
        await draw(page, state);
        await tick(page, 1000);
        const where = `${iso} ${String(size[0])}`;
        expect(await page.locator(wait).first().isVisible(), where).toBe(true);
        if (iso.startsWith("2027"))
          expect(await page.locator("[data-chips-none]").count(), where).toBe(1);
      } finally {
        await page.close();
      }
    }
  });

  // How to join is the sign-up tag's main job (#1730, the lead): where its turns have no room to
  // take turns, it never falls back to the places left alone, though "1 place left" is shorter.
  it("says how to join, never the places left alone, where only one turn has room", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const finals = { kind: "finals", label: "The Finals", text: "", time: "", detail: null, at: "", turns: [{ text: "Join: /finals in Discord", short: "Join: /finals" }, { text: "1 place left" }] }; // prettier-ignore
    let gone = 0;
    // A sweep of chip sizes across the room the short forms need, so some leave room for one only.
    for (let px = 30; px <= 72; px += 3) {
      const css = `.lanstage-widget__chip { font-size: ${String(px)}px !important; }`;
      const page = await screenPage(browser, code, [1920, 1080], Date.parse(PULSE.time), (await FONTS) + css); // prettier-ignore
      try {
        const state = structuredClone(PULSE);
        for (const r of state.regions)
          for (const w of r.widgets)
            if (w.widget === "clock") w.view = { ...w.view, chips: [finals] };
        await draw(page, state);
        const seen: string[] = [];
        for (const ms of [0, 8000]) {
          await tick(page, ms);
          seen.push(await page.evaluate(() => {
            const tag = document.querySelector<HTMLElement>(".lanstage-widget__chip--finals");
            if (tag === null || tag.getClientRects().length === 0 || tag.hasAttribute("data-chip-away")) return ""; // prettier-ignore
            const on = [...tag.querySelectorAll<HTMLElement>(".lanstage-widget__chip-turn")].find((t) => !t.hasAttribute("data-turn-away")); // prettier-ignore
            const short = tag.hasAttribute("data-chip-short") ? on?.querySelector(".lanstage-widget__chip-short") : null; // prettier-ignore
            return (short ?? on?.querySelector(".lanstage-widget__chip-long") ?? on)?.textContent ?? ""; // prettier-ignore
          })); // prettier-ignore
        }
        const where = `${String(px)} px: ${seen.join(" / ")}`;
        if (seen.some((s) => s.includes("1 place left"))) expect(seen.some((s) => s.includes("/finals")), where).toBe(true); // prettier-ignore
        if (seen.some((s) => s === "")) gone += 1;
      } finally {
        await page.close();
      }
    }
    // The sweep reaches sizes where the turns have no room, and there the tag gives way.
    expect(gone, "no size left the turns without room").toBeGreaterThan(0);
  });

  it("holds the layout guard to a chip where the half header has room for one", () => {
    expect(guardDrawn("dashboard-header-chips", "default")).not.toContain("data-chips-none");
  });
});
