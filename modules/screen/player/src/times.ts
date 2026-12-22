/**
 * The event's times as the state's `display.times` carries them (#1486), read with the service's
 * own table (src/compose/times.ts), so a value missing (a server that predates them) or out of
 * range plays the default here too, and each default is written once. One store per page: the
 * screen sets it from every state it takes (screen.ts), and the boxes read it as they draw.
 */
import { DEFAULT_TIMES, timesOf } from "../../src/compose/times.js";
import type { Times } from "../../src/compose/times.js";

let current: Readonly<Times> = DEFAULT_TIMES;

/** Also sets the page pace on the screen's `root`, for a bar that fills over a page's hold. */
export function setTimes(given: unknown, root?: HTMLElement): void {
  const held =
    typeof given === "object" && given !== null ? (given as Record<string, unknown>) : {};
  current = timesOf((key, fallback) => (key in held ? held[key] : fallback));
  // run-of-show.css: the bar's 12 s and 10 s are today's holds, which pageMs scales by this.
  root?.style.setProperty("--lanstage-page-pace", String(pageMs(1)));
}

export const times = (): Readonly<Times> => current;

/**
 * A paged view's hold at the event's pace: `base` is today's hold, which keeps its share of a
 * list's page (`page_seconds`), so one setting turns every page faster or slower in step.
 */
export const pageMs = (base: number): number =>
  (base * current.page_seconds) / DEFAULT_TIMES.page_seconds;
