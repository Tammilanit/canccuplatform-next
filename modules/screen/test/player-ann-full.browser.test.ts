/// <reference lib="dom" />
/**
 * The full-screen important announcement (#1183, clip 13), in Chromium: no "3 min left" line (the
 * product owner read it as misinformation: it counted the card's own time on screen), and the
 * boxes in its nearby column take the theme's inner padding and corner radius, as every other box
 * of the screen does. "Pizza is here" full screen on the Pulse, the CI's own hand (ann-full-enter).
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, plainCss, screenPage, synthwaveCss } from "./player-browser.js";
import { ANNOUNCE_VIEWS } from "./stack/announce-levels.mjs";

interface State {
  time: string;
  display: Record<string, unknown>;
}
const ZONES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State; portrait: State };
const [PULSE, PULSE_PORTRAIT] = [ZONES.landscape, ZONES.portrait];

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("the full-screen important announcement", () => {
  it("names no time left, and pads and rounds its nearby boxes as the screen's", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const view = ANNOUNCE_VIEWS.find((v) => v.view === "ann-full-enter");
    if (view === undefined) throw new Error("no ann-full-enter");
    const now = Date.now();
    const state = view.make(now)<State>({ ...structuredClone(PULSE), time: new Date(now).toISOString() }); // prettier-ignore
    state.display = { ...state.display, motion_level: "party" };
    const page = await screenPage(browser, code, [1920, 1080], now, await synthwaveCss());
    try {
      await draw(page, state);
      const got = await page.$eval(
        ".lanstage-region--_full > .lanstage-widget--announcement",
        (card) => {
          const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"; // prettier-ignore
          // The screen's own box radius, as a region's box resolves it.
          const probe = document.createElement("div");
          probe.style.borderRadius = "var(--lanstage-card-radius)";
          card.append(probe);
          const radius = getComputedStyle(probe).borderTopLeftRadius;
          probe.remove();
          const boxes = [
            ...card.querySelectorAll(".lanstage-widget__aside > .lanstage-widget"),
          ].map((b) => {
            const s = getComputedStyle(b);
            return { radius: s.borderTopLeftRadius, pad: [s.paddingTop, s.paddingLeft].map(parseFloat) }; // prettier-ignore
          });
          const left = [...card.querySelectorAll(".lanstage-widget__left, .lanstage-widget__timebar")].filter(shown); // prettier-ignore
          return { text: card.textContent, left: left.length, radius, boxes };
        },
      );
      expect(got.left).toBe(0);
      expect(got.text).not.toMatch(/\bleft\b|Ending/);
      expect(got.boxes.length).toBeGreaterThan(0);
      for (const b of got.boxes) {
        expect(b.radius, JSON.stringify(got)).toBe(got.radius);
        // At least the screen's box padding at 1080p (2.4 and 2.8 units of 10.8 px).
        expect(b.pad[0], JSON.stringify(got)).toBeGreaterThan(20);
        expect(b.pad[1], JSON.stringify(got)).toBeGreaterThan(24);
      }
    } finally {
      await page.close();
    }
  });

  /** The stack's run of show (ann-full-minute's CI shot): an item now, and a later one delayed. */
  const BUSY = {
    title: "Run of show",
    heading: "Run of show",
    items: [
      { id: "it_1", name: "Dinner", state: "now", state_text: "Now", starts_text: "20:00", ends_text: "20:55", starts_at: null, ends_at: null, delay_minutes: 0, location: "Café", kind: "meal" }, // prettier-ignore
      { id: "it_2", name: "Demo Game Cup, semis", state: "delayed", state_text: "Delayed", starts_text: "21:15", ends_text: null, starts_at: null, ends_at: null, delay_minutes: 15, location: "Stage", kind: "tournament" }, // prettier-ignore
    ],
    later: [],
    page: "Next",
    pages: [{ state: "on" }, { state: "off" }],
    qr: null,
    stale: false,
    empty: false,
  };
  function busy<S>(state: S): S {
    const regions = (state as { regions: { widgets: { widget: string; view: unknown }[] }[] }).regions; // prettier-ignore
    for (const r of regions)
      for (const w of r.widgets) if (w.widget === "agenda_now") w.view = BUSY;
    return state;
  }

  // The card's own sizes (its title, body and label) are its block's: the boxes nested in its
  // column keep the column's, as `.lanstage-widget__aside > .lanstage-widget` sets them.
  it("draws its nearby boxes at the column's sizes, not the card's", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const view = ANNOUNCE_VIEWS.find((v) => v.view === "ann-full-enter");
    if (view === undefined) throw new Error("no ann-full-enter");
    const now = Date.now();
    const state = view.make(now)<State>(busy({ ...structuredClone(PULSE), time: new Date(now).toISOString() })); // prettier-ignore
    const page = await screenPage(browser, code, [1920, 1080], now, await plainCss());
    try {
      await draw(page, state);
      const got = await page.evaluate(() => {
        const px = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
        const card = document.querySelector(".lanstage-region--_full > .lanstage-widget--announcement"); // prettier-ignore
        const own = card?.querySelector(":scope > .lanstage-widget__level > .lanstage-widget__title"); // prettier-ignore
        return {
          title: own ? px(own) : 0,
          nested: [...document.querySelectorAll(".lanstage-widget__aside > .lanstage-widget")].flatMap((box) =>
            [...box.querySelectorAll(".lanstage-widget__body, .lanstage-widget__title, .lanstage-widget__kicker")].map(
              (el) => ({ box: box.className, part: el.className, px: px(el), column: px(box) }),
            ),
          ), // prettier-ignore
        };
      });
      expect(got.nested.length, JSON.stringify(got)).toBeGreaterThan(0);
      for (const n of got.nested) {
        expect(n.px, JSON.stringify(n)).toBeLessThan(got.title / 2);
        if (n.part.includes("__body")) expect(n.px, JSON.stringify(n)).toBeCloseTo(n.column, 0);
      }
    } finally {
      await page.close();
    }
  });

  // The padded boxes still fit their column: the QR and its label lie whole inside the card and
  // above the ticker, the full screen's last strip (ann-full-minute's CI shot).
  for (const name of ["ann-full-enter", "ann-full-minute"])
    for (const size of [
      [1920, 1080],
      [3840, 2160],
      [1080, 1920],
    ] as [number, number][])
      it(`fits its nearby boxes above the ticker (${name}, ${size.join("x")})`, async () => {
        if (browser === undefined || code === undefined) throw new Error("no browser");
        const view = ANNOUNCE_VIEWS.find((v) => v.view === name);
        if (view === undefined) throw new Error(`no ${name}`);
        const now = Date.now();
        const zone = size[0] > size[1] ? PULSE : PULSE_PORTRAIT;
        const state = view.make(now)<State>(busy({ ...structuredClone(zone), time: new Date(now).toISOString() })); // prettier-ignore
        // The default look, as the CI shot has it.
        const page = await screenPage(browser, code, size, now, await plainCss());
        try {
          await draw(page, state);
          await page.evaluate(() => {
            for (const a of document.getAnimations())
              if (a.effect?.getTiming().iterations !== Infinity) a.finish();
          });
          const got = await page.evaluate(() => {
            const rect = (el: Element | null) => el?.getBoundingClientRect() ?? null;
            const card = rect(document.querySelector(".lanstage-region--_full > .lanstage-widget--announcement")); // prettier-ignore
            const ticker = rect(document.querySelector('.lanstage-region[data-role="ticker"]'));
            const parts = [...document.querySelectorAll(".lanstage-widget__aside > .lanstage-widget, .lanstage-widget__aside .lanstage-widget__qr > *")]; // prettier-ignore
            // The run of show gives way down to its first row, never to none.
            const body = document.querySelector(".lanstage-widget__aside .lanstage-widget__body");
            const first = rect(body?.firstElementChild ?? null);
            const bodyRect = rect(body);
            return {
              row: first !== null && bodyRect !== null && first.height > 0 && first.bottom <= bodyRect.bottom + 1, // prettier-ignore
              card: card && { top: card.top, bottom: card.bottom },
              ticker: ticker && ticker.height > 0 ? ticker.top : null,
              parts: parts.map((p) => ({ cls: p.className, top: rect(p)?.top ?? 0, bottom: rect(p)?.bottom ?? 0 })), // prettier-ignore
            };
          });
          if (got.card === null) throw new Error("no full card");
          expect(got.row, JSON.stringify(got)).toBe(true);
          expect(got.parts.length, JSON.stringify(got)).toBeGreaterThan(2);
          const floor = Math.min(got.card.bottom, got.ticker ?? Infinity);
          for (const p of got.parts) {
            expect(p.top, JSON.stringify(got)).toBeGreaterThanOrEqual(got.card.top - 1);
            expect(p.bottom, JSON.stringify(got)).toBeLessThanOrEqual(floor + 1);
          }
        } finally {
          await page.close();
        }
      });
});
