// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { driftAt, FADE_MS } from "../src/display.js";
import { legacyMotion } from "@lanstage/ui";
import { levelOf } from "../src/motion.js";
import { countdownText, drawWidget, elapsedText, fillCountdowns, liveView } from "../src/widget.js";

const view = (over: Record<string, unknown>) => ({ qr: null, stale: false, empty: false, ...over });

describe("a widget on the screen", () => {
  it("carries its type, and the empty and stale states as the stable classes", () => {
    const w = drawWidget("ticker", null, view({ text: "Hi" }), []);
    expect(w.className).toBe("lanstage-widget lanstage-widget--ticker");
    expect(w.querySelector(".lanstage-widget__line")?.textContent).toBe("Hi");
    const gone = drawWidget("agenda_now", null, view({ empty: true, stale: true }), []);
    expect(gone.classList.contains("lanstage-is-empty")).toBe(true);
    expect(gone.classList.contains("lanstage-is-stale")).toBe(true);
  });

  it("draws with the theme's template when it has one for the type", () => {
    const theirs = [{ name: "clock", widget: "clock", tree: [{ field: "time" }, { text: "!" }] }];
    expect(drawWidget("clock", null, view({ time: "18:42" }), theirs).textContent).toBe("18:42!");
  });

  it("draws a type it has no template for as an empty widget, never an error", () => {
    const w = drawWidget("playlist", null, view({ empty: true }), []);
    expect(w.childNodes.length).toBe(0);
    expect(w.classList.contains("lanstage-widget--playlist")).toBe(true);
  });
});

describe("what ticks on the device", () => {
  const at = Date.parse("2026-03-14T18:42:30Z");

  it("keeps the clock's fields current in the event's time zone", () => {
    const clock = liveView(
      "clock",
      view({ iso: "x", time: "00:00", date: "y" }),
      at,
      "Europe/Helsinki",
    );
    expect(clock).toMatchObject({
      iso: "2026-03-14T18:42:00.000Z",
      time: "20:42",
      date: "Sat 14 Mar",
    });
    const other = view({ title: "t" });
    expect(liveView("agenda_now", other, at, "UTC")).toBe(other);
  });

  it("counts down to a time: hours, minutes and seconds, never below zero", () => {
    expect(countdownText(Date.parse("2026-03-14T19:30:00Z") - at)).toBe("00:47:30");
    expect(countdownText(26 * 3600_000 + 1)).toBe("26:00:01");
    expect(countdownText(-5000)).toBe("00:00:00");
  });

  // #1120: time gone by rounds down, so a heat's clock is never a second ahead or "00:00" at the hour.
  it("counts time gone by in whole seconds, minutes and seconds in its first hour", () => {
    expect(elapsedText(200)).toBe("00:00");
    expect(elapsedText(59_400)).toBe("00:59");
    expect(elapsedText(3_599_400)).toBe("59:59");
    expect(elapsedText(3_600_000)).toBe("01:00:00");
    expect(elapsedText(26 * 3600_000 + 1999)).toBe("26:00:01");
    expect(elapsedText(-5000)).toBe("00:00");
  });

  it("counts a heat up from its start and a countdown down, each rounded its own way", () => {
    const start = Date.parse("2026-03-14T18:00:00Z");
    const box = document.createElement("div");
    box.innerHTML =
      '<time class="lanstage-widget__tw-elapsed" datetime="2026-03-14T18:00:00Z"></time><time datetime="2026-03-14T19:00:00Z"></time>';
    const [elapsed, left] = [...box.querySelectorAll("time")];
    fillCountdowns(box, start + 200);
    expect(elapsed?.textContent).toBe("00:00");
    expect(left?.textContent).toBe("01:00:00");
    fillCountdowns(box, start + 500);
    expect(left?.textContent).toBe("01:00:00");
    fillCountdowns(box, start + 3_599_400);
    expect(elapsed?.textContent).toBe("59:59");
    expect(left?.textContent).toBe("00:00:01");
    fillCountdowns(box, start + 3_600_000);
    expect(elapsed?.textContent).toBe("01:00:00");
  });

  it("fills every empty <time datetime> with the time left, and keeps it counting", () => {
    const box = document.createElement("div");
    box.innerHTML =
      '<time datetime="2026-03-14T19:30:00Z"></time><time datetime="2026-03-14T19:30:00Z">19:30</time><time datetime="junk"></time>';
    fillCountdowns(box, at);
    const [left, fixed, junk] = [...box.querySelectorAll("time")];
    expect(left?.textContent).toBe("00:47:30");
    expect(fixed?.textContent).toBe("19:30");
    expect(junk?.textContent).toBe("");
    fillCountdowns(box, at + 1000);
    expect(left?.textContent).toBe("00:47:29");
  });

  // #779: the hero's chip says when an earlier item starts, in words, so the card keeps one clock.
  it("says a chip's time in hours and minutes, never as a second ticking clock", () => {
    const chip = (left: number) => {
      const box = document.createElement("div");
      const target = new Date(at + left).toISOString();
      box.innerHTML = `<time class="lanstage-widget__chip-time" datetime="${target}"></time>`;
      fillCountdowns(box, at);
      return box.textContent;
    };
    expect(chip(4 * 3600_000 + 53 * 60_000 + 59_000)).toBe("4 h 54 min");
    expect(chip(2 * 3600_000)).toBe("2 h");
    expect(chip(45 * 60_000)).toBe("45 min");
    expect(chip(20_000)).toBe("1 min");
  });

  // #1088, frame r3-10a: the run of show's next item says "in 12 min", not a clock that ticks.
  it("says how long until the run of show's next item in words, and none once it has started", () => {
    const box = document.createElement("div");
    const target = new Date(at + 12 * 60_000 - 20_000).toISOString();
    box.innerHTML = `<time class="lanstage-widget__in" datetime="${target}"></time>`;
    fillCountdowns(box, at);
    expect(box.textContent).toBe("in 12 min");
    fillCountdowns(box, at + 12 * 60_000);
    expect(box.textContent).toBe("");
  });

  it("drops the chip once its item has started, also with no new state", () => {
    const box = document.createElement("div");
    const target = new Date(at + 30_000).toISOString();
    box.innerHTML = `<p class="lanstage-widget__chip"><span>Doors open in</span><time class="lanstage-widget__chip-time" datetime="${target}"></time></p>`;
    const chip = box.querySelector<HTMLElement>(".lanstage-widget__chip");
    fillCountdowns(box, at);
    expect([chip?.hidden, box.querySelector("time")?.textContent]).toEqual([false, "1 min"]);
    fillCountdowns(box, at + 30_000);
    expect(chip?.hidden).toBe(true);
    expect(box.querySelector("time")?.textContent).toBe("");
  });
});

describe("how the screen moves", () => {
  it("draws the zone's level, none under reduced motion, and moderate as lively from an older server", () => {
    expect(levelOf({ motion_level: "party", motion: "moderate" }, false)).toBe("party");
    expect(levelOf({ motion_level: "party", motion: "moderate" }, true)).toBe("none");
    expect(levelOf({ motion: "moderate" }, false)).toBe("lively");
    expect(levelOf({ motion: "calm" }, false)).toBe("calm");
    expect(levelOf(undefined, false)).toBe("lively");
    expect(levelOf({ motion_level: "wild", motion: "none" }, false)).toBe("none");
    // Region transitions and the ticker keep the three ways of `display.motion`.
    expect(["none", "calm", "lively", "party"].map((l) => legacyMotion(l as never))).toEqual([
      "none",
      "calm",
      "moderate",
      "moderate",
    ]);
    // Never a cut (#787 D5): an opacity crossfade at `none`, about 1.2 s with a move above it.
    expect(FADE_MS.none).toBe(400);
    expect(FADE_MS.calm).toBe(FADE_MS.moderate);
  });

  it("drifts one step a minute round a circle in an hour, the same on every screen", () => {
    const hour = Date.parse("2026-03-14T18:00:00Z");
    expect(driftAt(hour)).toEqual({ x: 1, y: 0 });
    expect(driftAt(hour + 59_999)).toEqual({ x: 1, y: 0 });
    const quarter = driftAt(hour + 15 * 60_000);
    expect(quarter.x).toBeCloseTo(0);
    expect(quarter.y).toBeCloseTo(1);
    expect(driftAt(hour + 30 * 60_000).x).toBeCloseTo(-1);
  });
});
