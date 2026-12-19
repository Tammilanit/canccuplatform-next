// @vitest-environment happy-dom
// In the hero, nowhere else (#900 D, the PO's decision): what the hero shows, a rotation's turn or
// a claim, no other box of the screen shows meanwhile, for every kind of box. The other box shows
// its next item, or its idle choice, and has its own back once the hero has moved on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimState } from "../src/claims.js";
import { Screen } from "../src/screen.js";
import type { Region, ScreenState, WidgetState } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const widget = (type: string, view: Record<string, unknown>, dwell = 10): WidgetState => ({
  widget: type,
  template: null,
  dwell_seconds: dwell,
  view: { qr: null, stale: false, empty: false, ...view },
});
const ticker = (text: string) => widget("ticker", { text });
const food = widget("food_status", { title: "Food", orders: [], big_text: "18:30" });
const wifi = widget("venue_info", { wifi: [{ ssid: "Demo", password: null, note: null }] });
const photo = (url: string) =>
  widget("photo", { url, caption: null, author: null, photos: [{ url, caption: null }] });

function region(id: string, over: Partial<Region> = {}): Region {
  return {
    id,
    role: id,
    area: { column: 1, row: 1, columns: 6, rows: 6 },
    layer: 0,
    rotation: "sequence",
    order: [0, 1],
    cycle_started_at: iso(T0),
    idle: "logo",
    idle_view: null,
    widgets: [ticker("a"), ticker("b")],
    claim: null,
    ...over,
  };
}

/** Moments' pizza moment: `pizza_placed` draws as the food box (claims.ts). */
function pizza(over: Partial<ClaimState> = {}): ClaimState {
  return {
    override_id: "ov_pizza",
    hidden: false,
    role: "venue_rail",
    rank: 40,
    template: "pizza_placed",
    content: { title: "Food", orders: [], big_text: "19:10" },
    steps: null,
    sound: null,
    on_end: "resume",
    starts_at: iso(T0),
    ends_at: iso(T0 + 60_000),
    expires_at: null,
    ...over,
  };
}

const state = (regions: Region[]): ScreenState =>
  screenState({
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions,
    display: { motion: "moderate", motion_level: "none", drift: false },
  });

const host = { serverNow: () => Date.now(), reducedMotion: () => false };
/** The type of the widget a box turned to last: while a turn fades, the outgoing one is there too. */
const shown = (root: ParentNode, id: string): string | undefined =>
  [
    ...(root
      .querySelector(`.lanstage-region--${id}`)
      ?.querySelectorAll(":scope > .lanstage-widget.lanstage-is-active") ?? []),
  ]
    .at(-1)
    ?.className.match(/lanstage-widget--([a-z_]+)/)?.[1];

describe("in the hero, nowhere else (#900 D)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 + 1000 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("leaves a food claim out of the venue rail while the hero's turn shows the food box", () => {
    const hero = region("hero", { widgets: [food, ticker("h")] });
    const venue = region("venue_rail", { order: [0], widgets: [wifi], claim: pizza() });
    const screen = new Screen(host);
    const root = screen.draw(state([hero, venue]));
    // 0–10 s: the hero shows the food box, so the venue rail shows its own rotation, not the claim.
    expect(shown(root, "hero")).toBe("food_status");
    expect(shown(root, "venue_rail")).toBe("venue_info");
    // 10–20 s: the hero has moved on, and the claim is the venue rail's again.
    vi.setSystemTime(T0 + 11_500);
    screen.tick();
    vi.setSystemTime(T0 + 14_500);
    screen.tick();
    expect(shown(root, "hero")).toBe("ticker");
    expect(shown(root, "venue_rail")).toBe("food_status");
  });

  it("leaves the food box out of every other box while the hero holds a food claim", () => {
    const hero = region("hero", { claim: pizza({ override_id: "ov_hero", role: "hero" }) });
    const venue = region("venue_rail", { widgets: [food, wifi] });
    const rail = region("rail", { order: [0], widgets: [wifi], claim: pizza() });
    const screen = new Screen(host);
    const root = screen.draw(state([hero, venue, rail]));
    expect(shown(root, "hero")).toBe("food_status");
    // The venue rail's turn is the food box: it shows its next item instead.
    expect(shown(root, "venue_rail")).toBe("venue_info");
    // A box whose own claim is the food box shows its rotation meanwhile.
    expect(shown(root, "rail")).toBe("venue_info");
  });

  it("leaves a box with nothing else to its idle choice", () => {
    const hero = region("hero", { widgets: [food, ticker("h")] });
    const venue = region("venue_rail", { order: [], widgets: [], claim: pizza() });
    const screen = new Screen(host);
    const root = screen.draw(state([hero, venue]));
    expect(shown(root, "hero")).toBe("food_status");
    expect(shown(root, "venue_rail")).toBe("logo");
  });

  it("shows the same photo once: a box whose turn is the hero's photo shows its next item", () => {
    const hero = region("hero", { widgets: [photo("/api/screen/files/p1.jpg"), ticker("h")] });
    const side = region("side", {
      widgets: [photo("/api/screen/files/p1.jpg"), ticker("s")],
    });
    const other = region("other", {
      widgets: [photo("/api/screen/files/p2.jpg"), ticker("o")],
    });
    const screen = new Screen(host);
    const root = screen.draw(state([hero, side, other]));
    expect(shown(root, "hero")).toBe("photo");
    expect(shown(root, "side")).toBe("ticker");
    // Another photo is other content: it stays.
    expect(shown(root, "other")).toBe("photo");
  });

  it("shows one claim once: a box holding the hero's own claim shows its rotation meanwhile", () => {
    const card = {
      template: "announcement",
      content: { title: "Doors close at 23:00", body: "", level: "info" },
    };
    const hero = region("hero", {
      claim: pizza({ ...card, override_id: "ov_ann", role: "hero" }),
    });
    const rail = region("rail", {
      order: [0],
      widgets: [wifi],
      claim: pizza({ ...card, override_id: "ov_ann", role: "rail" }),
    });
    const screen = new Screen(host);
    const root = screen.draw(state([hero, rail]));
    expect(shown(root, "hero")).toBe("announcement");
    expect(shown(root, "rail")).toBe("venue_info");
  });
});
