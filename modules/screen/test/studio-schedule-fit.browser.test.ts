/// <reference lib="dom" />
/**
 * #1706's acceptance test in Chromium: the Schedule of three zones over four days, in the shell
 * with the Studio's own stylesheets, at 1280 and 390 px. Every day can be reached (its picker is
 * shown, with every day), and nothing is cut off: the page and the calendar never scroll
 * sideways, every window lies inside the calendar, and no two labels lie on each other (a
 * stretch's words as far as the stretch shows them, the hours and the now badge). #1717 adds one
 * zone over two and three days side by side, and Main hall's three windows overlapping from 18:00:
 * a drawn line is never cut to fewer than 8 characters (a stretch too narrow for them has none).
 */
import { readFile } from "node:fs/promises";
import { html, raw, shellPage } from "@lanstage/ui";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./player-browser.js";
import { oneDayShown } from "../src/studio/schedule-pieces.js";
import { DAYS, ZONES, schedulePage } from "./schedule-three-zones.js";

const ORIGIN = "http://studio.test";
const STATIC = new URL("../static/", import.meta.url);
const UI_CSS = new URL("../../../packages/ui/ui.css", import.meta.url);

function documentOf(zone: string, day: string, days: readonly string[]): string {
  const { body, style } = schedulePage(zone, day, [...days], true);
  return String(
    shellPage({
      title: "Screen studio",
      description: "Which playlist each zone's screens play.",
      surface: "admin",
      cssHref: "/static/ui.css",
      head: html`<link rel="stylesheet" href="/static/studio.css" /><link
          rel="stylesheet"
          href="/static/studio-schedule.css"
        /><style>
          ${raw(style)}
        </style>`,
      session: { userName: "Demo crew", rights: new Set(["screen.content.read"]) },
      current: "screen",
      width: "wide",
      tabs: ["Live", "Devices", "Zones and layouts", "Moments", "Scenes", "Schedule", "Content", "Ticker", "Pins"].map((label) => ({ href: "#", label, current: label === "Schedule" })), // prettier-ignore
      body,
    }),
  );
}

/** Fewer characters than this of a drawn line say too little: such a stretch draws no words. */
const LEAST_CHARACTERS = 8;

/** What the page shows that may not be cut off or lie on another, measured in the page. */
function measure(least: number) {
  const region = document.querySelector(".lanstage-sched__scroll") as HTMLElement;
  const box = region.getBoundingClientRect();
  const shown = (el: Element) => (el as HTMLElement).offsetParent !== null;
  const out: string[] = [];
  const page = document.documentElement.scrollWidth - window.innerWidth;
  if (page > 0) out.push(`the page scrolls ${page}px sideways`);
  const grid = region.scrollWidth - region.clientWidth;
  if (grid > 0) out.push(`the calendar scrolls ${grid}px sideways`);
  for (const b of document.querySelectorAll(".lanstage-sched__block")) {
    if (!shown(b)) continue;
    const r = b.getBoundingClientRect();
    if (r.left < box.left - 1 || r.right > box.right + 1) out.push(`a window is cut off: ${b.getAttribute("title")}`); // prettier-ignore
  }
  type Label = { text: string; r: { left: number; right: number; top: number; bottom: number } };
  const labels: Label[] = [];
  for (const line of document.querySelectorAll(".lanstage-sched__line")) {
    if (!shown(line) || !line.textContent.trim()) continue;
    const r = line.getBoundingClientRect();
    const p = (line.closest(".lanstage-sched__piece") as HTMLElement).getBoundingClientRect();
    const seen = { left: Math.max(r.left, p.left), right: Math.min(r.right, p.right), top: Math.max(r.top, p.top), bottom: Math.min(r.bottom, p.bottom) }; // prettier-ignore
    if (seen.bottom - seen.top > 1) labels.push({ text: line.textContent.trim(), r: seen });
    const text = line.textContent.trim();
    const node = line.firstChild;
    if (line.scrollWidth > line.clientWidth && node !== null) {
      // The characters that lie wholly before the ellipsis, which takes about a character's width.
      const range = document.createRange();
      const room = line.getBoundingClientRect().left + line.clientWidth;
      const pen = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      pen.font = getComputedStyle(line).font;
      const ellipsis = pen.measureText("…").width;
      let shownChars = 0;
      for (let i = 0; i < text.length; i += 1) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        if (range.getBoundingClientRect().right > room - ellipsis) break;
        shownChars += 1;
      }
      if (shownChars < Math.min(least, text.length)) out.push(`"${text}" is cut to ${shownChars} characters`); // prettier-ignore
    }
  }
  const badge = document.querySelector(".lanstage-sched__now-badge");
  if (badge !== null && shown(badge)) labels.push({ text: `now ${badge.textContent.trim()}`, r: badge.getBoundingClientRect() }); // prettier-ignore
  for (const el of document.querySelectorAll(".lanstage-sched__hours > div > span")) {
    if (!shown(el) || getComputedStyle(el).visibility === "hidden") continue;
    labels.push({ text: el.textContent.trim(), r: el.getBoundingClientRect() });
  }
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      const [a, b] = [labels[i] as Label, labels[j] as Label];
      const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (x > 1 && y > 1) out.push(`"${a.text}" lies on "${b.text}"`);
    }
  }
  const picker = document.querySelector<HTMLElement>('nav[aria-label="Day"]');
  const days = picker === null || !shown(picker) ? 0 : picker.querySelectorAll("a").length;
  return { out, days, columns: [...document.querySelectorAll(".lanstage-sched__day")].filter(shown).map((d) => d.getAttribute("data-date")) }; // prettier-ignore
}

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)(
  "the schedule of three zones over two to four days in Chromium",
  () => {
    for (const width of [1280, 390]) {
      it(
        `reaches every day and cuts nothing off at ${width} px`,
        { timeout: 120_000 },
        async () => {
          if (browser === undefined) throw new Error("no browser");
          const page = await browser.newPage({ viewport: { width, height: 900 } });
          try {
            await page.route(`${ORIGIN}/**`, async (route) => {
              const path = new URL(route.request().url()).pathname;
              if (path === "/static/ui.css") return route.fulfill({ contentType: "text/css", body: await readFile(UI_CSS, "utf8") }); // prettier-ignore
              if (path.startsWith("/static/")) return route.fulfill({ contentType: "text/css", body: await readFile(new URL(path.slice(8), STATIC), "utf8") }); // prettier-ignore
              if (path !== "/schedule") return route.fulfill({ status: 404, body: "" });
              const q = new URL(route.request().url()).searchParams;
              return route.fulfill({ contentType: "text/html; charset=utf-8", body: documentOf(q.get("zone") ?? "all", q.get("day") ?? "", DAYS.slice(0, Number(q.get("days")))) }); // prettier-ignore
            });
            for (const days of [DAYS, DAYS.slice(0, 2), DAYS.slice(0, 3)]) {
              for (const zone of ["all", ...ZONES.map((z) => z.key)]) {
                // One zone over a few days shows them side by side on a PC; a phone shows one.
                const one = width < 640 || oneDayShown(zone === "all" ? ZONES.length : 1, days.length); // prettier-ignore
                for (const day of days) {
                  const what = `${zone} ${day} of ${days.length} days at ${width}`;
                  await page.goto(`${ORIGIN}/schedule?zone=${zone}&day=${day}&days=${days.length}`); // prettier-ignore
                  const seen = await page.evaluate(measure, LEAST_CHARACTERS);
                  expect(seen.out.join("\n"), what).toBe("");
                  expect(seen.days, what).toBe(one ? days.length : 0);
                  expect(seen.columns, what).toEqual(one ? [day] : days);
                }
              }
            }
          } finally {
            await page.close();
          }
        },
      );
    }
  },
);
