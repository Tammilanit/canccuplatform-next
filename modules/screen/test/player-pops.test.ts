// @vitest-environment happy-dom
/**
 * The player's side of #919: `next_chip` drawn as a chip inside its box over the box's own turns,
 * and the `milestone` and `photo_pop` templates (docs/design/widgets.md).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Screen } from "../player/src/screen.js";
import type { ScreenState } from "../player/src/state.js";
import { drawWidget, liveView } from "../player/src/widget.js";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const MIN = 60_000;
const at = (ms: number) => new Date(NOW + ms).toISOString();

const widget = (type: string, view: Record<string, unknown>, dwell = 10) => ({
  widget: type,
  template: null,
  embed: null,
  dwell_seconds: dwell,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

const CHIP = widget("next_chip", {
  label: "Semifinals",
  target_at: at(12 * MIN),
  starts_text: "12:12",
});
const AGENDA = widget("agenda_now", {
  title: "Now and next",
  items: [{ name: "Warm-up", state: "now", state_text: "Now", starts_text: "11:00" }],
  later: [],
});

function stateWith(widgets: ReturnType<typeof widget>[], order: number[]): ScreenState {
  return {
    state_version: 1,
    time: new Date(NOW).toISOString(),
    tenant: { id: "demo", name: "Demo Event", time_zone: "UTC", status: "live" },
    device: { id: "dv_1", name: "Hall left", mirror: false },
    zone: { key: "main", name: "Main hall", epoch: "e1" },
    bundle: { version: "1.0.0" },
    theme: { revision: 1, tokens_css_url: null, css_url: null, logo_url: null, templates: [] },
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions: [
      {
        id: "rail",
        role: "rail",
        area: { column: 9, row: 2, columns: 4, rows: 6 },
        layer: 0,
        rotation: "sequence",
        order,
        cycle_started_at: new Date(NOW).toISOString(),
        indicator: "off",
        idle: "logo",
        idle_view: null,
        widgets,
        claim: null,
      },
    ],
    ticker: null,
    display: { motion: "calm", drift: false },
  };
}

function draw(state: ScreenState) {
  const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
  const root = screen.draw(state);
  return { screen, root };
}

const chipOf = (root: HTMLElement) =>
  root.querySelector<HTMLElement>(".lanstage-region--rail > .lanstage-region__chip");

describe("next_chip", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is drawn inside its box, over the box's turn, counting down in words", () => {
    vi.useFakeTimers({ now: NOW });
    const { root } = draw(stateWith([AGENDA, CHIP], [0]));
    const chip = chipOf(root);
    expect(chip?.hidden).toBe(false);
    expect(chip?.querySelector(".lanstage-widget--next_chip")).not.toBeNull();
    expect(chip?.textContent).toContain("Semifinals");
    expect(chip?.querySelector(".lanstage-widget__chip-time")?.textContent).toBe("12 min");
    // The box's own turn is still drawn beside it.
    expect(
      root.querySelector(".lanstage-region--rail > .lanstage-widget--agenda_now"),
    ).not.toBeNull();
  });

  it("stays the same chip while the box turns, and goes once its item has started", () => {
    vi.useFakeTimers({ now: NOW });
    const other = widget("venue_info", { wifi: [{ ssid: "Demo", password: null, note: null }] });
    const { screen, root } = draw(stateWith([AGENDA, other, CHIP], [0, 1]));
    const first = chipOf(root);
    vi.advanceTimersByTime(15_000);
    screen.tick();
    expect(chipOf(root)).toBe(first);
    vi.advanceTimersByTime(12 * MIN);
    screen.tick();
    expect(chipOf(root)?.hidden).toBe(true);
  });

  it("steps aside while the box counts down to the same item itself", () => {
    vi.useFakeTimers({ now: NOW });
    const countdown = widget("countdown", { label: "Semifinals", target_at: at(12 * MIN) });
    const { root } = draw(stateWith([countdown, CHIP], [0]));
    expect(chipOf(root)?.hidden).toBe(true);
  });

  it("draws nothing while it is empty or switched off", () => {
    vi.useFakeTimers({ now: NOW });
    const empty = { ...CHIP, view: { ...CHIP.view, empty: true } };
    expect(chipOf(draw(stateWith([AGENDA, empty], [0])).root)).toBeNull();
    const off = { ...CHIP, enabled: false };
    expect(chipOf(draw(stateWith([AGENDA, off], [0])).root)).toBeNull();
  });
});

describe("the milestone and photo pop templates", () => {
  it("draws a milestone as its number and what it counts", () => {
    const el = drawWidget("milestone", null, {
      kind: "hours",
      value: 1000,
      value_text: "1,000",
      label: "hours played",
      text: "1,000 hours played",
      reached_at: at(0),
      until: at(5 * MIN),
    }, []); // prettier-ignore
    expect(el.classList.contains("lanstage-widget--milestone")).toBe(true);
    expect(el.querySelector(".lanstage-widget__big")?.textContent).toBe("1,000");
    expect(el.querySelector(".lanstage-widget__label")?.textContent).toBe("hours played");
  });

  it("draws a full screen's chip beside the word Milestone and the device's clock (#1240, r5-03)", () => {
    const now = Date.parse("2026-12-11T21:07:00Z");
    const view = liveView("milestone", {
      value_text: "1,000",
      full: { kicker: "New record", label: "hours played together", reached_text: "reached 23:07", tiles: null },
      head_clock: true,
    }, now, "Europe/Helsinki"); // prettier-ignore
    const el = drawWidget("milestone", null, { qr: null, stale: false, empty: false, ...view }, []);
    const kicker = el.querySelector(".lanstage-widget__kicker");
    expect(kicker?.querySelector(".lanstage-widget__chip")?.textContent).toBe("New record");
    expect(kicker?.textContent).toBe("New recordMilestone");
    expect(el.querySelector(".lanstage-widget__milestone-clock")?.textContent).toBe(
      "Fri 11 Dec23:07",
    );
    // In its box there is no clock, and "New record" is the head's note across the box.
    const box = drawWidget("milestone", null, { qr: null, stale: false, empty: false, value_text: "1,000", label: "hours played" }, []); // prettier-ignore
    expect(box.querySelector(".lanstage-widget__milestone-clock")).toBeNull();
    expect(box.querySelector(".lanstage-widget__chip")).toBeNull();
    expect(box.querySelector(".lanstage-widget__kicker")?.textContent).toBe("MilestoneNew record");
  });

  it("draws a photo pop as the frame's print (r5-05): the head, the print, the caption, who sent it", () => {
    const el = drawWidget("photo_pop", null, {
      url: "data:image/png;base64,iVBORw0KGgo=",
      caption: "The finals",
      author_name: "Player One",
      posted_at: at(0),
      until: at(10_000),
    }, []); // prettier-ignore
    expect(el.querySelector("img.lanstage-widget__image")).not.toBeNull();
    expect(
      el.querySelector(".lanstage-widget__pop-print > img.lanstage-widget__image"),
    ).not.toBeNull();
    expect(el.querySelector(".lanstage-widget__pop-head")?.textContent).toBe("Just inPhoto wall");
    expect(el.querySelector(".lanstage-widget__pop-sparkles")).not.toBeNull();
    expect(el.querySelector(".lanstage-widget__caption")?.textContent).toBe("The finals");
    expect(el.querySelector(".lanstage-widget__pop-by")?.textContent).toBe("sent by Player One");
  });

  it("draws the wall's featured photo as the same print over the whole wall", () => {
    const tile = { url: "/api/photos/p1/file", caption: "Team Echo", author_name: "Juno" };
    const el = drawWidget("photo", null, { ...tile, featured: true, tiles: [tile] }, []);
    const pop = el.querySelector(".lanstage-widget__pop");
    expect(pop?.querySelector(".lanstage-widget__pop-print > img")?.getAttribute("src")).toBe("/api/photos/p1/file"); // prettier-ignore
    expect(pop?.querySelector(".lanstage-widget__pop-by")?.textContent).toBe("sent by Juno");
  });
});
