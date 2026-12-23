// @vitest-environment happy-dom
// The event's times on the player (#1486): the state's `display.times`, read with the service's
// own table (src/compose/times.ts), so a missing or bad value plays today's default. One page
// pace moves every paged view in step, each keeping today's share of a list's page.
import { afterEach, describe, expect, it } from "vitest";
import { measureEpoch } from "../src/fit.js";
import { fitLists } from "../src/fit-engine.js";
import { turnFoodViews } from "../src/food-views.js";
import { syncHeaderChips } from "../src/header-chips.js";
import { turnHot } from "../src/hot-fit.js";
import { hoursPage } from "../src/run-of-show.js";
import type { Region } from "../src/state.js";
import { pageMs, setTimes, times } from "../src/times.js";
import { turnPages } from "../src/tourney-motion.js";
import { DEFAULT_TIMES } from "../../src/compose/times.js";

afterEach(() => {
  setTimes(undefined);
});

describe("the player's times", () => {
  it("are the defaults until a state names its own, and a bad value is the default", () => {
    expect(times()).toEqual(DEFAULT_TIMES);
    setTimes({ page_seconds: 16, news_seconds: 9999, lower_third_seconds: "20" });
    expect(times()).toEqual({ ...DEFAULT_TIMES, page_seconds: 16 });
    setTimes(null);
    expect(times()).toEqual(DEFAULT_TIMES);
  });

  it("scale every page turn with the event's page_seconds", () => {
    expect(pageMs(12_000)).toBe(12_000);
    setTimes({ page_seconds: 16 });
    expect(pageMs(12_000)).toBe(24_000);
  });
});

describe("one page pace (page_seconds)", () => {
  const region = { area: { column: 1, row: 1, columns: 6, rows: 6 } } as Region;
  const layout = { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } };
  const hours = { rows: [] };
  const page = (ms: number) => (hoursPage(region, { hours }, layout, ms) === null ? "next" : "hours"); // prettier-ignore

  it("the run of show's Next holds 12 s and Hours 10 s, twice as long at 16 s a page", () => {
    expect([page(11_000), page(13_000), page(23_000)]).toEqual(["next", "hours", "next"]);
    setTimes({ page_seconds: 16 });
    expect([page(23_000), page(25_000), page(43_000), page(45_000)]).toEqual(["next", "hours", "hours", "next"]); // prettier-ignore
  });

  it("the food box's two views turn every page", () => {
    document.body.innerHTML = `<div class="lanstage-region" data-role="hero"><div class="lanstage-widget--food_status"><div class="lanstage-widget__join"></div></div></div>`; // prettier-ignore
    const box = document.querySelector(".lanstage-widget--food_status") as HTMLElement;
    const join = (ms: number) => (turnFoodViews(document.body, ms), box.classList.contains("lanstage-food--join")); // prettier-ignore
    expect([join(7_000), join(9_000)]).toEqual([false, true]);
    setTimes({ page_seconds: 12 });
    expect([join(9_000), join(13_000)]).toEqual([false, true]);
  });

  it("the hot game's facts and QR turn at 10 s, in step", () => {
    document.body.innerHTML = `<div class="lanstage-widget--hot_game"><div class="lanstage-widget__follow"></div></div>`; // prettier-ignore
    const el = document.querySelector<HTMLElement>(".lanstage-widget--hot_game") as HTMLElement;
    const shown = (ms: number) => (turnHot(document.body, ms), el.dataset.hotPage);
    expect([shown(9_000), shown(11_000)]).toEqual(["facts", "follow"]);
    setTimes({ page_seconds: 16 });
    expect([shown(11_000), shown(21_000)]).toEqual(["facts", "follow"]);
  });

  it("the tournament's called matches take 10 s turns, in step", () => {
    document.body.innerHTML = `<div class="lanstage-widget__tw-frames"><i></i><i></i></div>`;
    const second = () => document.querySelectorAll(".lanstage-widget__tw-frames > i")[1];
    const on = (ms: number) => (turnPages(document.body, ms), second()?.classList.contains("lanstage-is-on")); // prettier-ignore
    expect([on(9_000), on(11_000)]).toEqual([false, true]);
    setTimes({ page_seconds: 16 });
    expect([on(11_000), on(21_000)]).toEqual([false, true]);
  });

  /** happy-dom lays nothing out: give `el` a size, as a drawn box has. */
  const sized = (el: Element, width: number, height = 100) => {
    Object.defineProperty(el, "clientWidth", { value: width, configurable: true });
    Object.defineProperty(el, "clientHeight", { value: height, configurable: true });
  };

  it("a long list's pages hold 8 s each, twice as long at 16 s a page", () => {
    document.body.innerHTML = `<div class="lanstage-region" data-role="rail"><div class="lanstage-widget lanstage-widget--voice_rooms" data-fit-pages="2"><ol class="lanstage-widget__body"><li class="lanstage-widget__row" data-fit-page="0"></li><li class="lanstage-widget__row" data-fit-page="1"></li></ol></div></div>`; // prettier-ignore
    const box = document.querySelector<HTMLElement>(".lanstage-widget--voice_rooms") as HTMLElement;
    sized(box, 400, 300);
    // Its plan is already made for this size: only the page turns.
    box.dataset.fitKey = `400x300:2:${measureEpoch()}`;
    const page = (ms: number) => (fitLists(document.body, ms), box.dataset.fitPage);
    expect([page(7_000), page(9_000)]).toEqual(["0", "1"]);
    setTimes({ page_seconds: 16 });
    expect([page(9_000), page(15_000), page(17_000)]).toEqual(["0", "0", "1"]);
  });

  it("the header's chips take 8 s turns, twice as long at 16 s a page", () => {
    const chip = `<span class="lanstage-widget__chip"></span>`;
    document.body.innerHTML = `<div class="lanstage-widget--clock">${chip.repeat(4)}</div>`;
    const clock = document.querySelector<HTMLElement>(".lanstage-widget--clock") as HTMLElement;
    sized(clock, 1200);
    const chips = [...clock.querySelectorAll(".lanstage-widget__chip")];
    // Two at once: the turn on screen is the one whose chips are not away.
    const turn = (ms: number) => (syncHeaderChips(document.body, ms), chips.findIndex((c) => !c.hasAttribute("data-chip-away")) / 2); // prettier-ignore
    expect([turn(7_000), turn(9_000)]).toEqual([0, 1]);
    setTimes({ page_seconds: 16 });
    expect([turn(9_000), turn(15_000), turn(17_000)]).toEqual([0, 0, 1]);
  });

  it("the tournament's live cycle holds each page at the event's pace", () => {
    const pageOf = (kind: string) => `<div class="lanstage-widget__tw-page--${kind}"></div>`;
    document.body.innerHTML = `<div class="lanstage-widget__tw-cycle">${pageOf("now")}${pageOf("next")}</div>`; // prettier-ignore
    const pages = [...document.querySelectorAll(".lanstage-widget__tw-cycle > div")];
    const on = (ms: number) => (turnPages(document.body, ms), pages.findIndex((p) => p.classList.contains("lanstage-is-on"))); // prettier-ignore
    // Now playing 20 s, next up 8 s.
    expect([on(19_000), on(21_000), on(29_000)]).toEqual([0, 1, 0]);
    setTimes({ page_seconds: 16 });
    expect([on(21_000), on(39_000), on(41_000), on(57_000)]).toEqual([0, 0, 1, 0]);
  });
});
