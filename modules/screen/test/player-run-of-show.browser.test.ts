/// <reference lib="dom" />
/**
 * The run of show's rows in a box too small for them all (#1088; the fit cascade's last step):
 * the rows that do not fit are counted in one "+N more" line, never dropped unsaid, and a box
 * whose rows grow after the fit (a late web font) is fitted again rather than cut.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { POOL_NOW } from "./pool-facts.js";
import { WIDE_FONT, entry, inBox, start, stop } from "./box-fill-kit.js";
import { tick } from "./player-browser.js";

const browser = await start();
afterAll(stop);

const at = (h: number, m = 0) => `2026-12-02T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`; // prettier-ignore
const row = (i: number, name: string, state: string) => ({
  id: `it_${String(i)}`,
  name,
  state,
  starts_text: `${String(13 + i)}:30`,
  ends_text: `${String(14 + i)}:00`,
  starts_at: at(11 + i, 30),
  ends_at: at(12 + i),
  delay_minutes: 0,
  location: "Café",
  kind: "activity",
});
const NAMES = ["Dinner", "Board games corner", "Pub quiz", "Speedrun showcase", "Movie night", "Breakfast"]; // prettier-ignore
const view = { title: "Run of show", items: NAMES.map((n, i) => row(i, n, i === 0 ? "now" : "next")), later: [] }; // prettier-ignore

/** The run of show with its Hours page, as compose sends it (any line: only its being there turns the pages). */
const paged = {
  ...view,
  heading: "Run of show",
  page: "Next",
  pages: [{ state: "on" }, { state: "off" }],
  hours: { items: [], empty: false, page: "Hours", pages: [{ state: "off" }, { state: "on" }] },
};
/** From the kit's clock to the start of a Next page (run-of-show.ts: Next 12 s, Hours 10 s). */
const TO_NEXT = (22_000 - (POOL_NOW.getTime() % 22_000)) % 22_000;

/** The shown rows' parts that reach under the page footer, by their text. */
function underFooter(id: string): string[] {
  const box = document.querySelector<HTMLElement>(`.lanstage-region--${id} > .lanstage-widget`);
  const foot = box?.querySelector(":scope > .lanstage-widget__pages")?.getBoundingClientRect();
  if (box === null || foot === undefined) return ["no page footer"];
  return [...box.querySelectorAll(".lanstage-widget__row, .lanstage-widget__row > *")]
    .filter(
      (el) =>
        el.closest(".lanstage-widget__pages") === null &&
        el.getClientRects().length > 0 &&
        el.getBoundingClientRect().bottom > foot.top + 1,
    )
    .map((el) => el.textContent);
}

interface Drawn {
  off: number;
  more: string | null;
  over: boolean;
}

/** The rows folded away, the "+N more" line, and whether a shown row runs past the box. */
function drawn(id: string): Drawn {
  const box = document.querySelector<HTMLElement>(`.lanstage-region--${id} > .lanstage-widget`);
  if (box === null) throw new Error("no box");
  const foot = box.getBoundingClientRect().bottom - parseFloat(getComputedStyle(box).paddingBottom);
  const shown = [...box.querySelectorAll(".lanstage-widget__row")].filter((r) => r.getClientRects().length > 0); // prettier-ignore
  return {
    off: box.querySelectorAll(".lanstage-widget__row--off").length,
    more: box.querySelector(".lanstage-widget__row--more")?.textContent ?? null,
    over: shown.some((r) => r.getBoundingClientRect().bottom > foot + 1),
  };
}

describe.skipIf(browser === undefined)(
  "the run of show in a small box",
  { timeout: 60_000 },
  () => {
    it("counts the rows it cannot show in one +N more line", async () => {
      const d = await inBox("Dashboard box", { entry: entry("agenda_now", view) }, (page) =>
        page.evaluate(drawn, "right_now"),
      );
      expect(d.off).toBeGreaterThan(0);
      expect(d.more).toBe(`+${String(d.off)} more`);
      expect(d.over).toBe(false);
    });

    // The lead's plan-vs-build check (frame r2-10c): past midnight the rows are headed by their
    // day, and a cut day's line says which day it counts, "+4 more on Saturday".
    it("heads the next day's rows with their weekday and counts them as that day's", async () => {
      const next = (i: number, name: string) => ({ ...row(i, name, "next"), starts_at: `2026-03-15T${String(6 + i).padStart(2, "0")}:00:00Z` }); // prettier-ignore
      const midnight = { ...paged, items: [row(0, "Dinner", "next")], later: NAMES.map((n, i) => next(i + 1, n)) }; // prettier-ignore
      const d = await inBox("Dashboard box", { entry: entry("agenda_now", midnight) }, async (page) => {
        await tick(page, TO_NEXT + 500);
        return {
          drawn: await page.evaluate(drawn, "right_now"),
          days: await page.evaluate(() => [...document.querySelectorAll(".lanstage-widget__day")].map((d) => d.textContent)), // prettier-ignore
        };
      }); // prettier-ignore
      expect(d.days).toEqual(["Sunday"]);
      expect(d.drawn.off).toBeGreaterThan(0);
      expect(d.drawn.more).toBe(`+${String(d.drawn.off)} more on Sunday`);
    });

    it("keeps every row above the page footer, and counts the rest", async () => {
      const d = await inBox(
        "Dashboard box",
        { entry: entry("agenda_now", paged) },
        async (page) => {
          await tick(page, TO_NEXT + 500);
          return {
            under: await page.evaluate(underFooter, "right_now"),
            drawn: await page.evaluate(drawn, "right_now"),
          };
        },
      );
      expect(d.under).toEqual([]);
      expect(d.drawn.more).toBe(`+${String(d.drawn.off)} more`);
    });

    it("draws a turn line between the page's name and its dots, as frame 10b", async () => {
      const line = await inBox(
        "Dashboard box",
        { entry: entry("agenda_now", paged) },
        async (page) => {
          await tick(page, TO_NEXT + 500);
          return page.evaluate(() => {
            const foot = document.querySelector(
              ".lanstage-region--right_now .lanstage-widget__pages",
            );
            const label = foot
              ?.querySelector(".lanstage-widget__page-label")
              ?.getBoundingClientRect();
            const dots = foot?.querySelector(".lanstage-widget__dots")?.getBoundingClientRect();
            if (foot === null || label === undefined || dots === undefined) return null;
            const before = getComputedStyle(foot, "::before");
            return { content: before.content, width: parseFloat(before.width), room: dots.left - label.right, image: before.backgroundImage }; // prettier-ignore
          });
        },
      );
      expect(line?.content).toBe('""');
      expect(line?.image).toContain("gradient");
      // The line takes most of the room between the name and the dots.
      expect(line?.width ?? 0).toBeGreaterThan(0.5 * (line?.room ?? 0));
    });

    // #1491: the pages hold for the event's `page_seconds` (times.ts, pageMs), and so does the bar.
    it("fills the turn line over each page's hold, at the event's page pace", async () => {
      const bars = (seconds: number | null) =>
        inBox(
          "Dashboard box",
          { entry: entry("agenda_now", paged) },
          async (page) => {
            const cycle = (22_000 * (seconds ?? 8)) / 8;
            const bar = () =>
              page.evaluate(() => {
                const foot = document.querySelector(
                  ".lanstage-region--right_now > .lanstage-is-active > .lanstage-widget__pages",
                );
                return foot === null ? null : getComputedStyle(foot, "::before").animationDuration;
              });
            await tick(page, ((cycle - (POOL_NOW.getTime() % cycle)) % cycle) + 500);
            const next = await bar();
            await tick(page, (cycle * 12) / 22);
            return [next, await bar()];
          },
          "",
          (state) => {
            if (seconds !== null) state.display = { ...(state.display as object), times: { page_seconds: seconds } }; // prettier-ignore
          },
        );
      expect(await bars(null)).toEqual(["12s", "10s"]);
      expect(await bars(16)).toEqual(["24s", "20s"]);
    });

    // In a box that draws the rows it holds: a rail draws two and the Dashboard's look one, and
    // both count the rest from the start (#1566), so neither has a row left to fold.
    it("fits again when its rows grow after the fit", async () => {
      const d = await inBox("Pulse hero", { entry: entry("agenda_now", view) }, async (page) => {
        const before = await page.evaluate(drawn, "hero");
        await page.addStyleTag({
          content:
            ".lanstage-widget--agenda_now .lanstage-widget__row { padding-block: 60px !important }",
        });
        await tick(page, 1000);
        return { before, after: await page.evaluate(drawn, "hero") };
      });
      expect(d.after.over).toBe(false);
      expect(d.after.off).toBeGreaterThan(d.before.off);
      expect(d.after.more).toBe(`+${String(d.after.off)} more`);
    });

    // Frames r3-10a and r2-10b: the next item's card leads, a short day follows it, the footer
    // stands at the box's bottom edge.
    const ahead = (min: number) => new Date(POOL_NOW.getTime() + min * 60_000).toISOString();
    const upcoming = (id: number, name: string, min: number, state = "next") => ({
      ...row(id, name, state),
      starts_text: `18:${String(min).padStart(2, "0")}`,
      starts_at: ahead(min),
    });
    const next = {
      ...paged,
      items: [upcoming(0, "Dinner", 0, "now"), upcoming(1, "Last call", 12)],
      later: [upcoming(2, "Warm-up", 22), upcoming(3, "Arena 2v2", 42)],
    };

    it("leads with the next item's card: its time, how long until it, its title, then the day", async () => {
      const d = await inBox("Pulse rail", { entry: entry("agenda_now", next) }, async (page) => {
        await tick(page, TO_NEXT + 500);
        return page.evaluate(() => {
          const box = document.querySelector<HTMLElement>(
            ".lanstage-region--rail > .lanstage-widget",
          );
          const shown = [...(box?.querySelectorAll(".lanstage-widget__row") ?? [])].filter((r) => r.getClientRects().length > 0); // prettier-ignore
          const size = (r: Element | undefined, part: string) => parseFloat(getComputedStyle(r?.querySelector(part) ?? document.body).fontSize); // prettier-ignore
          const foot = box
            ?.querySelector(":scope > .lanstage-widget__pages")
            ?.getBoundingClientRect();
          const inner = box === null ? 0 : box.getBoundingClientRect().bottom - parseFloat(getComputedStyle(box).paddingBottom); // prettier-ignore
          return {
            rows: shown.map((r) => r.querySelector(".lanstage-widget__name")?.textContent ?? ""),
            card: shown[1]?.querySelector(".lanstage-widget__in")?.textContent ?? null,
            timeBig: size(shown[1], ".lanstage-widget__starts") > size(shown[2], ".lanstage-widget__starts"), // prettier-ignore
            footGap: foot === undefined ? Number.NaN : inner - foot.bottom,
          };
        });
      });
      // What runs now stays a line above the card.
      expect(d.rows.slice(0, 3)).toEqual(["Dinner", "Last call", "Warm-up"]);
      expect(d.card).toBe("in 12 min");
      expect(d.timeBig, "the card's time is bigger than a schedule line's").toBe(true);
      expect(d.footGap, "the footer stands at the box's bottom edge").toBeLessThan(2);
    });

    // #1436: the stack's semis, delayed, an hour and more ahead. Synthwave's Audiowide time, "in
    // 1 h 14 min" and the "+15 min" badge were wider than the card, and the badge ran out of it.
    const late = {
      ...paged,
      items: [
        upcoming(0, "Dinner", 0, "now"),
        { ...upcoming(1, "Demo Game Cup, semis", 74, "delayed"), starts_text: "06:00", delay_minutes: 15 }, // prettier-ignore
      ],
      later: [upcoming(2, "Pub quiz", 90)],
    };
    const AUDIOWIDE = new URL("../../theming/fonts/audiowide-titillium/audiowide-400.woff2", import.meta.url); // prettier-ignore
    const DISPLAY = {
      Audiowide: readFile(AUDIOWIDE).then(
        (bytes) =>
          `@font-face{font-family:"t-aw";src:url(data:font/woff2;base64,${bytes.toString("base64")})}` +
          ':root{--lanstage-font-display:"t-aw"}',
      ),
      "Press Start 2P": WIDE_FONT,
    };

    for (const [face, css] of Object.entries(DISPLAY))
      it(`keeps the card's time, count and delay badge inside it in ${face}`, async () => {
        const d = await inBox(
          "Pulse rail",
          { entry: entry("agenda_now", late) },
          async (page) => {
            await tick(page, TO_NEXT + 500);
            return page.evaluate(() => {
              const card = document.querySelector(
                ".lanstage-region--rail .lanstage-widget__row--now + .lanstage-widget__row",
              );
              if (card === null) return { parts: [], out: ["no card"] };
              const c = card.getBoundingClientRect();
              const s = getComputedStyle(card);
              const [left, right] = [c.left + parseFloat(s.paddingLeft), c.right - parseFloat(s.paddingRight)]; // prettier-ignore
              const parts = [...card.children].filter((k) => k.getClientRects().length > 0);
              const r = (k: Element) => k.getBoundingClientRect();
              return {
                parts: parts.map((k) => k.textContent),
                out: parts
                  .filter((k) => r(k).left < left - 0.5 || r(k).right > right + 0.5)
                  .map((k) => `${k.textContent}: ${r(k).right.toFixed(0)} past ${right.toFixed(0)}`), // prettier-ignore
              };
            });
          },
          await css,
        );
        expect(d.out).toEqual([]);
        expect(d.parts).toContain("+15 min");
        expect(d.parts.filter((p) => p.startsWith("in 1 h 1"))).toHaveLength(1);
      });

    // #1551, the weekly book's Starting soon at 13:22: the delayed semis' card, then two items
    // running now, in the Pulse rail. The fit folded both rows of what runs now ("+8 more"), but
    // the now row's own look outweighed the fold's `display: none`, so they stayed drawn, the
    // last one through the page footer.
    it("folds the rows of what runs now as it folds any other", async () => {
      const running = (id: number, name: string, min: number, ends: string) => ({ ...upcoming(id, name, min, "now"), ends_text: ends }); // prettier-ignore
      const two = {
        ...paged,
        items: [
          { ...upcoming(1, "Demo Game Cup, semis", -22, "delayed"), starts_text: "13:00", delay_minutes: 15 }, // prettier-ignore
          running(2, "Board games corner", -30, "14:45"),
          running(3, "Demo Cup, final", -1, "14:21"),
        ],
        later: NAMES.map((n, i) => upcoming(10 + i, n, 90 + 20 * i)),
      };
      const d = await inBox("Pulse rail", { entry: entry("agenda_now", two) }, async (page) => {
        await tick(page, TO_NEXT + 500);
        return {
          under: await page.evaluate(underFooter, "rail"),
          folded: await page.evaluate(() =>
            [...document.querySelectorAll(".lanstage-region--rail .lanstage-widget__row--off")]
              .filter((r) => r.getClientRects().length > 0)
              .map((r) => r.textContent),
          ),
          more: await page.evaluate(() =>
            [...document.querySelectorAll(".lanstage-region--rail .lanstage-widget__row--more")]
              .filter((r) => r.getClientRects().length > 0)
              .map((r) => r.textContent),
          ),
        };
      });
      expect(d.folded, "a folded row is not drawn").toEqual([]);
      expect(d.under).toEqual([]);
      // The rail draws two rows of a list (rail.css), so its "+7 more" line goes to the footer.
      expect(d.more, "the folded rows are counted where they show").toEqual(["+7 more"]);
    });

    // #1551 review: late in the evening the folded rows are the next day's, so the rail's count
    // that moves into its footer says "+11 more on Wednesday", wider than the room beside "Next";
    // it pushed the page dots past the box's edge, which clipped them.
    for (const [face, css] of Object.entries({ default: "", ...DISPLAY }))
      it(`keeps the footer's count and dots inside the rail in ${face}`, async () => {
        const wed = (i: number, name: string) => ({ ...upcoming(10 + i, name, 0), starts_at: `2026-12-09T${String(6 + i).padStart(2, "0")}:00:00Z` }); // prettier-ignore
        const evening = { ...paged, items: [upcoming(0, "Dinner", 0, "now"), upcoming(1, "Last call", 12)], later: [...NAMES, ...NAMES].map((n, i) => wed(i, n)) }; // prettier-ignore
        const d = await inBox("Pulse rail", { entry: entry("agenda_now", evening) }, async (page) => {
          await tick(page, TO_NEXT + 500);
          return page.evaluate(() => {
            const box = document.querySelector<HTMLElement>(".lanstage-region--rail > .lanstage-widget"); // prettier-ignore
            const kids = [...(box?.querySelector(":scope > .lanstage-widget__pages")?.children ?? [])]; // prettier-ignore
            if (box === null || kids.length === 0) return { more: null, out: ["no footer"] };
            const b = box.getBoundingClientRect();
            const right = b.right - parseFloat(getComputedStyle(box).paddingRight);
            const r = (k: Element) => k.getBoundingClientRect();
            return {
              more: box.querySelector(".lanstage-widget__pages > .lanstage-widget__row--more")?.textContent ?? null, // prettier-ignore
              out: kids
                .filter((k) => r(k).right > right + 0.5 || k.scrollWidth > k.clientWidth + 1)
                .map((k) => `${k.className}: ${r(k).right.toFixed(0)} past ${right.toFixed(0)}`),
            };
          });
        }, await css); // prettier-ignore
        expect(d.out).toEqual([]);
        expect(d.more).toMatch(/^\+\d+ more/);
      });

    // #1551 review: a second row of what runs now is a now line too, not the next item's card.
    it("draws a row of what runs now after another as a now line, not as the card", async () => {
      const two = {
        ...paged,
        items: [row(0, "Dinner", "now"), row(1, "Board games corner", "now"), row(2, "Pub quiz", "next")], // prettier-ignore
      };
      const boxed = await inBox("Pulse rail", { entry: entry("agenda_now", two) }, async (page) => {
        await tick(page, TO_NEXT + 500);
        return page.evaluate(() =>
          [...document.querySelectorAll(".lanstage-region--rail .lanstage-widget__row")]
            .filter((r) => r.getClientRects().length > 0)
            .filter((r) => getComputedStyle(r).borderTopLeftRadius !== "0px")
            .map((r) => r.querySelector(".lanstage-widget__name")?.textContent),
        );
      });
      expect(boxed).toEqual(["Pub quiz"]);
    });
  },
);
